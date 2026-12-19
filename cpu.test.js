import { test, expect } from "bun:test";
import { Chip8 } from "./cpu.js";
import { bundledProfile } from "./profiles.js";
import { keyIndex, chipKey } from "./keypad.js";

function program(...ops) {
  return new Chip8(Uint8Array.from(ops.flatMap((op) => [op >> 8, op & 255])));
}
function frames(cpu, count) {
  for (let t = 0; t < count; t++) {
    cpu.tick();
    for (let i = 0; i < 12; i++) if (!cpu.step()) break;
  }
}
test("loads at 200, calls and returns to the following instruction", () => {
  const c = program(0x2206, 0x7001, 0x1204, 0x60ff, 0x00ee);
  expect(c.opcode).toBe(0x2206);
  frames(c, 1);
  expect(c.pc).toBe(0x204);
  expect(c.v[0]).toBe(0);
  expect(c.stack).toEqual([]);
});
test("bounds and invalid opcodes stop at the fault", () => {
  for (const rom of [new Uint8Array(), new Uint8Array(3585)])
    expect(() => new Chip8(rom)).toThrow();
  for (const op of [0x00ee, 0x5121, 0x9121, 0xf099, 0x2200, 0x1fff])
    expect(() => frames(program(op), 2)).toThrow();
  const c = program(0xafff, 0xf033);
  expect(() => frames(c, 1)).toThrow();
  expect(c.pc).toBe(0x202);
});
for (const [op, x, y, expected, flag] of [
  [0x8014, 255, 2, 1, 1],
  [0x8015, 3, 3, 0, 1],
  [0x8017, 5, 3, 254, 0],
  [0x8016, 8, 3, 1, 1],
  [0x801e, 7, 128, 0, 1],
  [0x8011, 3, 5, 7, 0],
  [0x8012, 3, 5, 1, 0],
  [0x8013, 3, 5, 6, 0],
  [0x8f14, 0, 2, 0, 0],
]) {
  test("ALU " + op.toString(16), () => {
    const c = program(op);
    c.v.set([x, y]);
    c.v[15] = 1;
    c.step();
    expect([c.v[0], c.v[15]]).toEqual([expected, flag]);
  });
}
test("BCD, bulk memory transfers and font", () => {
  const c = program(0x60fd, 0xa300, 0xf033, 0xf265, 0xf255, 0xf129);
  steps(c, 5);
  expect([...c.ram.slice(768, 774)]).toEqual([2, 5, 3, 2, 5, 3]);
  expect(c.i).toBe(774);
  c.step();
  expect([...c.memory(5)]).toEqual([240, 128, 240, 16, 240]);
});
function steps(cpu, count) {
  for (let i = 0; i < count; i++) cpu.step();
}
test("sprite starts modulo screen, clips, waits and collides", () => {
  const c = program(0xa050, 0x607f, 0x613f, 0xd015, 0xd015);
  frames(c, 1);
  expect(c.pc).toBe(0x208);
  expect(c.pixels.indexOf(1)).toBe(2047);
  expect(c.pixels.reduce((a, b) => a + b)).toBe(1);
  c.tick();
  c.step();
  expect(c.v[15]).toBe(1);
  expect(c.pixels.includes(1)).toBe(false);
});
test("timers run through key wait, release resolves it", () => {
  const c = program(
    0x6003,
    0xf015,
    0xf018,
    0xf10a,
    0xe1a1,
    0x6201,
    0xe19e,
    0x6301,
    0x1210,
  );
  frames(c, 1);
  c.key(0, true);
  frames(c, 2);
  expect([c.delay, c.sound, c.waiting]).toEqual([1, 1, 1]);
  c.key(0, false);
  frames(c, 3);
  expect([c.delay, c.sound, c.waiting, c.v[2], c.v[3]]).toEqual([
    0,
    0,
    null,
    0,
    1,
  ]);
});
test("Fishie reaches the complete sprite", async () => {
  const c = new Chip8(await Bun.file("fishie.ch8").bytes());
  frames(c, 600);
  expect(Bun.hash.crc32(c.pixels)).toBe(458341494);
});
test("Blinky matches the original ROM tile map before actors or RNG", async () => {
  const rom = await Bun.file("blinky").bytes();
  // Decode the 32x16 map at 919 directly, bypassing CPU and sprite renderer.
  const reference = Uint8Array.from({ length: 2048 }, (_, pos) => {
    const x = pos % 64,
      y = pos >> 6;
    const tile = rom[0x719 + (y >> 1) * 32 + (x >> 1)] & 15;
    return (rom[0x6f9 + tile * 2 + (y & 1)] >> (7 - (x & 1))) & 1;
  });
  function maze(profile, overrides) {
    const c = new Chip8(rom, profile, overrides);
    for (let i = 0; i < 30000 && c.pc !== 0x232; i++) {
      if (!c.step()) c.tick();
    }
    expect(c.pc).toBe(0x232);
    return c;
  }
  const c = maze(bundledProfile("blinky"));
  expect(c.pixels).toEqual(reference);
  expect(maze("vip").pixels).not.toEqual(reference);
  expect(maze("vip", { shiftX: true }).pixels).toEqual(reference);
  frames(c, 3600);
});
for (const profile of ["vip", "chip48"])
  test(profile + " shift, logic, transfer, draw and jump", () => {
    const vip = profile === "vip";
    const c = new Chip8(
      program(
        0x8126,
        0x832e,
        0x8131,
        0xa300,
        0xf155,
        0xd121,
        0xd121,
        0xb123,
      ).ram.slice(512),
      profile,
    );
    c.v.set([1, 6, 129, 4]);
    c.step();
    expect([c.v[1], c.v[15]]).toEqual(vip ? [64, 1] : [3, 0]);
    c.step();
    expect([c.v[3], c.v[15]]).toEqual(vip ? [2, 1] : [8, 0]);
    c.v[15] = 1;
    steps(c, 3);
    expect([c.v[15], c.i]).toEqual(vip ? [0, 770] : [1, 769]);
    c.step();
    expect(c.step()).toBe(!vip);
    if (vip) {
      c.tick();
      c.step();
    }
    c.step();
    expect(c.pc).toBe(0x123 + (vip ? 1 : 11));
  });
test("automatic profiles and independent overrides", () => {
  expect(bundledProfile("fishie.ch8")).toBe("vip");
  expect(bundledProfile("blinky")).toBe("chip48");
  const c = new Chip8([0xa3, 0, 0xf1, 0x55, 0xf1, 0x65], "chip48", {
    increment: "0",
    clearVF: true,
  });
  c.v[1] = 77;
  steps(c, 2);
  c.v[1] = 0;
  c.step();
  expect(c.v[1]).toBe(77);
  expect(c.i).toBe(0x300);
  expect(c.quirks.shiftX).toBe(true);
  expect(new Chip8([0, 224], "chip48").quirks.clearVF).toBe(false);
});
const dir = process.env.TIMENDUS_BIN;
if (dir) {
  const load = async (name, mode = 0) => {
    const c = new Chip8(await Bun.file(dir + "/" + name + ".ch8").bytes());
    c.ram[511] = mode;
    return c;
  };
  // CRCs of visually checked v4.3 screens, including the version label.
  for (const [name, crc] of Object.entries({
    "1-chip8-logo": 3146651297,
    "2-ibm-logo": 3010479211,
    "3-corax+": 3660005606,
    "4-flags": 3415878832,
    "5-quirks": 3261435971,
  })) {
    test(name, async () => {
      const c = await load(name, 1);
      frames(c, 600);
      expect(Bun.hash.crc32(c.pixels)).toBe(crc);
    });
  }
  for (const mode of [1, 2])
    test("6-keypad mode " + mode, async () => {
      const c = await load("6-keypad", mode);
      frames(c, 180);
      const idle = c.pixels.slice();
      c.key(6, true);
      frames(c, 60);
      expect(c.pixels).not.toEqual(idle);
      c.key(6, false);
      frames(c, 60);
      expect(c.pixels).toEqual(idle);
    });
  test("6-keypad ALL GOOD", async () => {
    const c = await load("6-keypad", 3);
    frames(c, 100);
    c.key(6, true);
    frames(c, 15);
    c.key(6, false);
    frames(c, 485);
    expect(Bun.hash.crc32(c.pixels)).toBe(3659910466);
  });
  test("7-beep SOS sound timer", async () => {
    const c = await load("7-beep");
    const pulses = [];
    for (let i = 0; i < 400 && pulses.length < 9; i++) {
      const before = c.sound;
      frames(c, 1);
      if (c.sound > before) pulses.push(c.sound);
    }
    expect(pulses).toEqual([10, 10, 10, 30, 30, 30, 10, 10, 10]);
  });
}
test("Blinky changes player position using mapped keyboard input", async () => {
  const rom = await Bun.file("blinky").bytes();
  for (const [key, x, y] of [
    ["3", 26, 10],
    ["a", 24, 12],
    ["S", 28, 12],
  ]) {
    const c = new Chip8(rom, "chip48");
    for (let i = 0; i < 50000 && c.pc !== 0x24e; i++) c.step();
    expect(c.pc).toBe(0x24e);
    expect([c.v[8], c.v[9]]).toEqual([26, 12]);
    const code = chipKey(keyIndex(key));
    c.key(code, true);
    for (let i = 0; i < 500 && c.pc !== 0x250; i++) c.step();
    c.key(code, false);
    expect(c.pc).toBe(0x250);
    expect([c.v[8], c.v[9]]).toEqual([x, y]);
  }
});
test("rejects truncated ROM and diagnoses unknown instructions", () => {
  expect(() => new Chip8([1])).toThrow("2–3584");
  expect(() => program(0xffff).step()).toThrow("Unsupported opcode ffff");
});
