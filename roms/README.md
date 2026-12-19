# Library credits

These six games come from the [CHIP-8 Archive](https://github.com/JohnEarnest/chip8Archive/tree/761e3ffc63f43e6a849e80714122feff2afca208).
The archive dedicates its contents to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
The catalog uses the archive's author handles and instructions per 60 Hz frame.
Only the six files in this directory are covered by this notice.

| File | Author | Instructions/frame |
| --- | --- | ---: |
| flightrunner.ch8 | TodPunk | 15 |
| mini-lights-out.ch8 | tobiasvl | 7 |
| tank.ch8 | Rectus | 200 |
| ghostEscape.ch8 | TomRintjema | 7 |
| superpong.ch8 | offstatic | 30 |
| tick.ch8 | StanislavDidus | 12 |

## Flight Runner restart fix

The original collision handlers call the game-over routine, which calls the
main loop again. Each crash leaves three addresses on the stack. This copy
tail-jumps to the game-over routine from either collision site and calls the
initialization routine before returning to the existing loop.

| File offset (hex) | Original opcode | Bundled opcode |
| --- | --- | --- |
| 099 | 22DF | 12DF |
| 109 | 22DF | 12DF |
| 103 | 2319 | 2211 |

All other ROMs are unmodified. The bundled Ghost Escape binary plays as a
column-stacking game. Its control hint describes the observed gameplay.
