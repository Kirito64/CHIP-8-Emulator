# How the Chip C compiler works

This guide explains how a few lines of C-style code become bytes that the
emulator runs. For what you can write, see [LANGUAGE.md](LANGUAGE.md).

## The big picture

A compiler is a pipeline. Each stage turns one representation into a simpler
one:

```
source text ─► lexer ─► parser ─► code generator ─► assembler ─► bytes
               tokens    syntax     instructions      addresses
                         tree       with labels       filled in
```

| File                    | Stage          | Job                                              |
| ----------------------- | -------------- | ------------------------------------------------ |
| `lexer.js`              | Lexer          | Split text into tokens: names, numbers, operators |
| `parser.js`             | Parser         | Arrange tokens into a tree that shows structure  |
| `codegen.js`            | Code generator | Choose registers and emit CHIP-8 instructions    |
| `assembler.js`          | Assembler      | Give labels addresses and encode the bytes       |
| `index.js`              | All of them    | `compile(source)` runs the pipeline              |
| `../editor.js`          | Editor         | Calls `compile`, shows results, links debugging  |
| `../highlight.js`       | Editor         | Colours the code as you type                     |

Everything runs in the browser. There is no server and nothing to install.

## Following one program through

```c
byte x = 3;

void main() {
  if (x < 5) x += 2;
}
```

### 1. Lexer: text to tokens

The lexer reads characters and groups them. It knows nothing about grammar:

```
byte | x | = | 3 | ; | void | main | ( | ) | { | if | ( | x | < | 5 | ) | x | += | 2 | ; | }
```

Each token remembers its line and column, which is how errors can say
"line 4:7". Two rules matter:

- **Longest match.** `<<=` is one operator, not `<`, `<`, `=`. The operator
  list is ordered longest first.
- **Numbers are checked here.** `0x2A`, `0b101` and `'A'` all become plain
  numbers, and anything above 255 is rejected at once.

### 2. Parser: tokens to a tree

The parser works out structure. The `if` line becomes:

```
if
├── condition:  <
│               ├── x
│               └── 5
└── then:       +=
                ├── x
                └── 2
```

It is a **recursive descent** parser: one function per grammar rule. For
operators it walks a table of precedence levels, from `||` (loosest) to
`*` (tightest). Each level parses its operands at the next, tighter level.
That is why `a + b * 2` puts `*` under `+`, so the multiplication happens
first.

The parser also catches C habits that do not fit, such as `int`, strings,
`#include` and arrays inside functions, and explains why.

### 3. Code generator: tree to instructions

This is the largest stage. It walks the tree and writes instructions that
still use **labels** (names) instead of addresses:

```
.start:
    LD V1, $03        ; x lives in register V1, starting at 3
    CALL main
.halt:
    JP .halt          ; main() returned: stop here
main:
    LD V0, $05
    SUBN V0, V1       ; V0 = x - 5. Only the borrow flag VF matters
    SNE VF, $01       ; VF is 1 when x >= 5: then do not skip...
    JP .endif2        ; ...this jump past the body
    ADD V1, $02       ; x += 2
.endif2:
    RET
```

The sections below explain the decisions behind this output.

### 4. Assembler: labels to bytes

The assembler makes two passes:

1. **Lay out.** Give each instruction the next 2-byte address from `0x200`,
   where CHIP-8 programs load, and note each label's address. Sprites,
   arrays and spilled variables go after the code.
2. **Encode.** Put each label's address into the instructions that use it:
   `JP .endif2` becomes `1210`, a jump to `0x210`.

Two passes are needed because a jump can point *forward* to code that has
not been placed yet. The result is 18 bytes:

```
61 03 22 06 12 04 60 05 80 17 4F 01 12 10 71 02 00 EE
```

The assembler also returns a **listing** (shown in the Assembly panel) and a
**source map** from each address to its source line. The editor uses the
source map to highlight your code while debugging.

## Where values live

CHIP-8 has sixteen 8-bit registers, V0 to VF, so every value is a byte:

| Register | Use                                                              |
| -------- | ---------------------------------------------------------------- |
| V0       | Scratch. Memory loads and stores go through it. Return values.   |
| V1–V9    | Variables                                                        |
| VA–VE    | Temporaries: partial results inside one expression               |
| VF       | The hardware flag, changed by maths and drawing. Never a variable |

**Variables** get registers in the order they are declared. When the nine are
used up, the rest are **spilled** to bytes of memory after the code. A spilled
variable costs three instructions to read (`LD I`, `LD V0, [I]`, copy), so the
first nine are much faster.

**Functions share registers when they can.** Real C keeps local variables on a
stack in memory. CHIP-8 has no stack you can address, so each function's
locals get fixed registers. The code generator draws the **call graph** (who
calls whom). A function avoids only the registers of the functions that can
be *below it on the call stack*. Two functions that never run at the same time,
such as `drawPlayer()` and `drawEnemy()` both called from `main()`, reuse the
same registers. The Variables panel shows the result.

This is also why **recursion is not allowed**. A second copy of a function
would overwrite the first copy's variables. The code generator finds recursion
with a depth-first search of the call graph and reports the cycle.

**Temporaries** are handed out by a tiny allocator. `alloc()` takes a free
register from VA–VE and `release()` returns it. If an expression needs more
than five at once, the compiler asks you to split it up. After every
statement it checks that all five are free again, which catches mistakes in
the compiler itself.

## Turning conditions into jumps

CHIP-8 has no "compare and branch" instruction. It only has **skip the next
instruction if…**:

| Instruction        | Skips the next instruction when |
| ------------------ | ------------------------------- |
| `SE Vx, n`         | Vx equals n                     |
| `SNE Vx, n`        | Vx does not equal n             |
| `SKP Vx` / `SKNP Vx` | key Vx is / is not held       |

So every condition becomes "skip, or fall into a jump". The function
`genBranch(condition, label, whenTrue)` writes code that jumps to `label`
when the condition is true (or false) and otherwise carries on.

- `==` and `!=` map straight onto `SE` and `SNE`.
- `<`, `<=`, `>` and `>=` subtract in V0 and read **VF**, which is 1 when there
  was no borrow, meaning the left side was greater or equal.
- `&&` and `||` need no extra instructions. They only change where each part
  jumps, which also gives C's short-circuit behaviour for free:

```
if (a && b)  →  if a is false, jump to else
                if b is false, jump to else
                body
```

When a condition is used as a **value** (`byte big = x > 9;`), the generator
loads 0, branches over a "load 1", and keeps the register.

## Things CHIP-8 cannot do in one instruction

- **Multiply** uses shift-and-add, the long multiplication you would do by
  hand in binary. Eight rounds: if the lowest bit of one number is set, add
  the other, then shift both.
- **Divide and remainder** use restoring long division. Eight rounds that
  shift in one bit of the dividend and subtract the divisor when it fits. A
  divisor of 128 or more fits at most once, so it takes a short separate path.
  That keeps the running remainder below 128, so shifting it never loses a
  bit.
- **Shifts by a variable amount** loop, counting down in V0.
- **Constants are worked out while compiling.** `255 / 7` becomes `36` with no
  instructions. Multiplying or dividing by a power of two becomes shifts.
- **Arrays** use the I register: `LD I, array`, `ADD I, index`, then load or
  store through V0.

**Quirks.** Some instructions behave differently on the original COSMAC VIP,
CHIP-48 and Octo. The generator only uses forms that agree everywhere. It
always shifts a register into itself, sets I before every memory access, and
never reads VF after `AND`, `OR` or `XOR`. The tests run on all three
profiles to prove it.

## Function calls

1. Evaluate every argument first, then copy them into the callee's parameter
   registers. Copying as you go would break `f(1, f(2, 3))`, where the inner
   call overwrites the outer call's parameters.
2. If the surrounding expression has temporaries in use, as in
   `a * 2 + f(b)`, save them to a small memory area just before the call.
   The callee uses VA–VE too.
3. `CALL f`, then copy the result out of V0 before restoring the saved
   temporaries, because restoring also goes through V0.

The CHIP-8 return stack holds 16 addresses, and the start code's
`CALL main` uses one of them. The compiler finds the deepest chain of calls
and reports it if it would not fit.

## Small clean-ups

The generator writes simple, predictable code and then tidies it. The
peephole pass removes a `JP` to the very next instruction, unless a skip
instruction guards that jump, since removing it would change what gets
skipped. Updates to register variables happen in place, so `x += 2` is one
`ADD V1, $02` instead of copy, add and copy back.

## The editor

- **Compile & run** calls `compile()` and passes the bytes to the emulator's
  normal `load()`, like a ROM file, with the Octo profile at 3000 Hz.
- **Errors** are thrown as `CompileError` with a line and column. `compile()`
  turns them into a result, and the editor highlights that line.
- **Highlighting while debugging.** After each frame the app tells the editor
  the program counter. When paused, the editor looks the address up in the
  source map and marks that C line and assembly row.
- **Breakpoints on C lines** are set at the line's first instruction, then
  handled by the existing debugger.
- **Syntax colouring** is a coloured copy of the code in a `<pre>` under a
  textarea whose own text is transparent. Both use the same font, padding and
  scroll position, so the colours sit exactly under what you type. The
  highlighter is separate from the lexer because it must never fail on
  half-typed code.

## Adding a built-in function

As an example, here is how to add `stop_beep()`, which silences the buzzer.

1. **Declare it** in `BUILTINS` in `codegen.js`. It takes no arguments and
   gives back no value:

   ```js
   stop_beep: { args: [0] },
   ```

   The editor colours it automatically, because `highlight.js` reads the same
   table.

2. **Generate its code** with a new case in `builtin()`. The sound timer can
   only be set from a register, so load 0 into scratch V0 first:

   ```js
   case "stop_beep":
     ldImm(0, 0);
     fx(0, 0x18, "LD ST, V0");
     return null;
   ```

3. **Document it** in `LANGUAGE.md` and the reference list in `index.html`.

4. **Test it** in `compiler.test.js`: compile a program that beeps and then
   stops, run it, and check that `cpu.sound` is 0.

## Tests

`compiler.test.js` compiles programs and runs them on the real `Chip8` CPU
until `main()` returns, then reads the results from memory. The main test
checks every operator on edge values such as 0, 127, 128 and 255 under all
three profiles, comparing each answer with JavaScript. Other tests cover
loops, nested calls, register sharing, spilled variables, drawing, keys,
timers and error messages. `highlight.test.js` checks that colouring never
adds or drops a character.

Run them with `bun test`.
