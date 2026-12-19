# Chip C

A small C-style language that compiles to CHIP-8 in the browser.

```c
sprite ball = { 0b11000000, 0b11000000 };
byte x = 30, y = 14;

void main() {
  while (1) {
    draw(ball, x, y);
    wait(2);
    draw(ball, x, y);       // drawing again erases (XOR)
    if (key(KEY_W)) y--;
    if (key(KEY_S)) y++;
  }
}
```

## Values

Every value is a `byte`: an unsigned 8-bit number from 0 to 255. Arithmetic
wraps, so `250 + 10` is `4` and `0 - 1` is `255`. Comparisons and `!` give 1 or 0.
`true` is 1 and `false` is 0.

Numbers can be written as `42`, `0x2A`, `0b00101010` or `'A'`.

## Declarations

```c
byte score;                  // global variable, starts at 0
byte lives = 3;              // global with an initial value
const byte SPEED = 2;        // compile-time constant, uses no memory
byte map[16];                // global array of up to 256 bytes, starts zeroed
byte table[4] = { 1, 2, 4, 8 };
sprite ship = { 0x18, 0x3C, 0x7E };  // 1-15 rows, 8 pixels wide
```

Arrays and sprites are global. Local variables are declared inside functions:
`byte i = 0;`. Locals without a value start at 0.

## Functions

```c
byte add(byte a, byte b) { return a + b; }
void reset() { score = 0; }
void main() { … }            // required: the program starts here
```

Functions take `byte` parameters and return `byte` or `void`.
Recursion is not allowed, because each function keeps its locals in fixed
registers. Calls can nest at most 15 deep.

## Statements

`if` / `else`, `while`, `do … while`, `for`, `break`, `continue`, `return`,
blocks `{ }`, assignments, calls, `x++` and `x--`.

## Operators

From lowest to highest precedence:

| Operators                          | Notes                                   |
| ---------------------------------- | --------------------------------------- |
| `=` `+=` `-=` `*=` `/=` `%=` `&=` `\|=` `^=` `<<=` `>>=` | assignment     |
| `\|\|`                             | stops early                             |
| `&&`                               | stops early                             |
| `\|`  `^`  `&`                     | bitwise                                 |
| `==` `!=`                          |                                         |
| `<` `<=` `>` `>=`                  | unsigned                                |
| `<<` `>>`                          |                                         |
| `+` `-`                            | wrap around                             |
| `*` `/` `%`                        | done in software, about 40 instructions |
| `!` `~` `-` `++` `--`              | prefix                                  |
| `x++` `x--` `a[i]` `f(…)`          | postfix                                 |

Dividing by zero gives a quotient of 0 and leaves the dividend as remainder.

## Built-in functions

| Call                     | Does                                                        |
| ------------------------ | ----------------------------------------------------------- |
| `clear()`                | Clears the screen.                                          |
| `draw(sprite, x, y)`     | XORs a sprite onto the screen. Returns 1 if a pixel was erased (collision). |
| `draw_digit(d, x, y)`    | Draws hex digit `d` (0-F) from the built-in font, 4×5 pixels. |
| `draw_number(n, x, y)`   | Draws `n` as three decimal digits, 5 pixels apart.          |
| `key(k)`                 | 1 while keypad key `k` is held, else 0.                     |
| `wait_key()`             | Pauses until a key is pressed and released; returns it.     |
| `random(mask)`           | A random byte ANDed with the constant `mask`: `random(63)` is 0-63. |
| `wait(frames)`           | Pauses for `frames` sixtieths of a second.                  |
| `set_delay(n)` / `delay()` | Sets or reads the 60 Hz delay timer.                     |
| `beep(frames)`           | Sounds the buzzer for `frames` sixtieths of a second.       |

The screen is 64×32. Sprites wrap at the edges.

## Keys

The keypad has 16 keys, 0x0 to 0xF. Each one maps to a computer key:

```
keypad       computer
1 2 3 C      1 2 3 4
4 5 6 D  →   Q W E R
7 8 9 E      A S D F
A 0 B F      Z X C V
```

`KEY_1` … `KEY_4`, `KEY_Q` … `KEY_R`, `KEY_A` … `KEY_F` and `KEY_Z` … `KEY_V`
name keypad keys by the computer key you press, so `key(KEY_W)` is
`key(0x5)`.

## How it runs

- Variables live in registers V1-V9 while they fit, then in memory.
  Functions that never run at the same time share registers.
- VA-VE hold intermediate results, V0 is scratch and carries return values,
  and VF is the hardware flag register.
- The compiled program uses only instructions that behave the same under
  every compatibility profile. It runs with the Octo profile.
- The assembly view shows every instruction, its address and the source
  line it came from.
