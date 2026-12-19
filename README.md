# CHIP-8 Emulator

Run `bun start` in this directory and open [127.0.0.1:3000](http://127.0.0.1:3000).
Tested with Bun 1.4.3. No dependency installation is needed. Use
`PORT=4138 bun start` to change the port or `bun run dev` for hot reload.

Fishie starts automatically. Select Blinky, drop a ROM on the page, or choose
**Load ROM** to open a local binary (2–3584 bytes). Files stay on your device.
Use the fullscreen button beside the program selector and Esc to exit.
**Display & audio** offers foreground and background colours and a short test
tone. The ROM buzzer is on by default and starts after your first click or key
press (browsers block audio until then). Click **Mute** to silence it.

## Write your own programs

Click **</> Code** to open the editor. Write a program in Chip C, a small
C-style language, and press **Compile & run** (⌘/Ctrl + Enter). It compiles in
the browser and runs at once. Start from one of the examples.

```c
sprite ball = { 0x60, 0xF0, 0xF0, 0x60 };

void main() {
  byte x = 10, y = 5;
  while (true) {
    draw(ball, x, y);
    wait(1);
    draw(ball, x, y);   // drawing again erases
    if (key(KEY_D)) x++;
  }
}
```

Every value is a byte, recursion is not allowed, and built-ins such as
`draw`, `key`, `random`, `wait` and `beep` map to CHIP-8 instructions. See
[the language reference](compiler/LANGUAGE.md). To learn how the compiler
turns code into bytes, read [how it works](compiler/HOW-IT-WORKS.md).

The **Assembly** panel lists every instruction with its address and source
line, and **Variables** shows which register or memory address each variable
uses. When the program is paused or stepped, the current C line and
instruction are highlighted. Click a line number or an assembly row to set a
breakpoint. The editor colours the code as you type, and your code is saved
in the browser.

The compiler lives in `compiler/`: `lexer.js` (text to tokens), `parser.js`
(tokens to syntax tree), `codegen.js` (tree to instructions and register
allocation) and `assembler.js` (labels to addresses and bytes).

## Cloudflare Workers

The emulator runs entirely in the browser. Wrangler serves [static assets](https://developers.cloudflare.com/workers/static-assets/)
from `dist/`. The build regenerates that directory, including all eight ROMs.
Keep account credentials outside the repository.

Run `bun install --frozen-lockfile` once for the deployment tools. Use
`bun run preview` to build and test locally or `bun run deploy --dry-run`
to check the package without publishing. For a manual release, authenticate
with `bunx wrangler login` and run `bun run deploy`.

For [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)
connect the GitHub repository and use the following settings.

| Setting | Value |
| --- | --- |
| Worker name | `chip-8-emulator` |
| Production branch | `main` |
| Root directory | Repository root |
| Build command | `bun run build` |
| Deploy command | `bunx wrangler deploy` |

## Game library

Choose **Library** to browse six locally bundled [CC0 games](roms/README.md).
Search by title, genre or author. Each preview runs on a separate emulator.
Closing with × or Escape returns to the previous game. Selecting a card starts
a fresh game with its controls above the screen. The program menu also lists
the games. No external requests are needed to play.

| Game | Keyboard | Speed |
| --- | --- | ---: |
| Flight Runner | W / A / S / D to steer | 900 Hz |
| Mini Lights Out | Use the 4 × 4 keypad to choose filled squares | 420 Hz |
| Tank! | A / D and W / S to aim, F to fire | 12,000 Hz |
| Ghost Escape | Tap X to align the bars | 420 Hz |
| Super Pong | E to serve, W / A / S / D to move | 1,800 Hz |
| Tick | Tap Z as the circle reaches the square | 720 Hz |

## Controls

Click or hold the on-screen keys, or use the corresponding keyboard positions.

```text
Keyboard          CHIP-8
1 2 3 4           1 2 3 C
Q W E R           4 5 6 D
A S D F           7 8 9 E
Z X C V           A 0 B F
```

- **Pause** freezes execution and timers. **Run** resumes. Hiding the page pauses it.
- **Step** pauses and executes one instruction. A pending key wait needs a press
  and release. A blocked draw advances to the next display tick.
- **Reset** restarts the loaded ROM with fresh RAM and registers.
- The debugger shows hexadecimal values. PC points to the next opcode (OP),
  I indexes memory, DT and ST are delay and sound timers, and SP is stack depth.
  Enter a hex address and press Enter or use −/+ to browse 64-byte pages.
  **Follow PC** returns to the highlighted instruction.

Blinky uses **3** to move up, **E** down, **A** left and **S** right.
The maze draws progressively. Increase CPU speed to shorten startup.

## Debugger

Open **Debugger** to see instructions around the highlighted PC. Click an
instruction or enter a hexadecimal address and press **Toggle BP**. Execution
stops before the instruction. Run continues past that occurrence. Breakpoints
survive reset and clear on a new ROM. The history keeps the last 32 executed
instructions and the stack shows return addresses with the newest first.
Orange values indicate changes since the previous execution batch or step.

| Key | Action |
| --- | --- |
| P | Pause or resume |
| N | Step into one instruction |
| O | Step over a call or execute one instruction |
| U | Run until the current subroutine returns |
| B | Toggle a breakpoint at PC |

## Compatibility

Automatic mode uses COSMAC VIP for Fishie and local files, and CHIP-48 for
bundled Blinky. Use **Compatibility** to force a profile or adjust individual
quirks. Changing settings restarts the program. Changing the profile or loading
a new ROM clears individual overrides. Entering or leaving a library game
restores automatic selection and the recommended CPU speed. All six games
use Octo CHIP-8 with VY shifts, V0 jumps, X + 1 register transfers, wrapping
sprites and no display wait. Logic preserves VF except in Tick, which
requests a cleared VF. Manual controls remain available after loading.

| Behaviour | COSMAC VIP | CHIP-48 |
| --- | --- | --- |
| Shift source | VY | VX |
| Logic clears VF | Yes | No |
| Jump offset register | V0 | VX |
| Advance I on register transfers | X + 1 | X |
| Limit draws to one per tick | Yes | No |

The transfer rule follows the [CHIP-48 compatibility notes](https://chip-8.github.io/extensions/#chip-48).
The override also supports leaving I unchanged.

The classic interpreter uses 4 KiB RAM, a 16-entry stack, a 64×32 XOR display,
and 60 Hz timers. Programs begin at 0x200 and the font at 0x050. Sprites
start modulo the screen size and clip at the edges.
Unsupported instructions (including native SYS calls), invalid memory accesses,
and stack errors pause execution. Super-CHIP and XO-CHIP are outside this profile.

Bun serves and bundles the browser app from `server.js`. The CPU in `cpu.js`
runs independently of the browser. The earlier Node implementation and its
package files are preserved in `legacy/` for reference.

## Tests

Run `bun test` for CPU, debugger, clock, gameplay and compiler tests. The
compiler tests run every operator on edge values under all three profiles and
compare the results with JavaScript. Blinky's test
independently decodes its tile map and compares every pixel at PC 0x232 before
the first actors appear. The soak tests simulate 30 minutes per bundled ROM.
The clock caps catch-up at 100 ms after a stall. To include the
[Timendus suite](https://github.com/Timendus/chip8-test-suite/tree/29996e227144f38226e1f854ed9f434a36926e45)
use the v4.3 checkout at commit `29996e2` and point to its bin directory.

```sh
TIMENDUS_BIN=/path/to/chip8-test-suite/bin bun test
```

The extra tests compare frame checksums against visually checked logo, Corax+,
flags, classic quirks and key-wait screens. They also check key-down and key-up
display changes and the SOS sound timer pattern. To check audio by ear, load
`7-beep.ch8`. Listen for three short, three long and three short tones.
Test 8 covers extended scrolling instructions.
