import { test, expect } from "bun:test";
import { Chip8 } from "./cpu.js";
import { games, gameFor } from "./library.js";
import { bundledProfile } from "./profiles.js";
import { chipKey, keyIndex } from "./keypad.js";

async function boot(id) {
  const game = gameFor("roms/" + id + ".ch8");
  const cpu = new Chip8(
    await Bun.file(game.url).bytes(),
    bundledProfile(game.path),
    game.quirks,
  );
  function advance(frames) {
    for (let t = 0; t < frames; t++) {
      cpu.tick();
      for (let i = 0; i < game.ticks; i++) if (!cpu.step()) break;
    }
  }
  function press(key, frames) {
    const code = chipKey(keyIndex(key));
    cpu.key(code, true);
    advance(frames);
    cpu.key(code, false);
  }
  return { cpu, advance, press };
}

test("all six library ROMs boot with their archive settings", async () => {
  expect(games.map((g) => g.ticks)).toEqual([15, 7, 200, 7, 30, 12]);
  for (const game of games) {
    const { cpu, advance } = await boot(game.id);
    expect(cpu.quirks).toEqual({
      waitDraw: false,
      shiftX: false,
      clearVF: game.id === "tick",
      wrap: true,
      increment: "x+1",
      jumpX: false,
    });
    advance(60);
    expect(cpu.pixels.includes(1)).toBe(true);
  }
});
test("Octo sprites wrap across both edges while VIP clips", () => {
  for (const profile of ["vip", "octo"]) {
    const c = new Chip8([0, 224], profile);
    c.i = 0x300;
    c.memory(2).set([192, 192]);
    c.draw(63, 31, 2);
    expect(c.pixels[2047]).toBe(1);
    expect(c.pixels[0]).toBe(Number(profile === "octo"));
  }
});
test("Flight Runner moves, crashes and restarts without leaking stack frames", async () => {
  const { cpu, advance, press } = await boot("flightrunner");
  advance(60);
  press("w", 12);
  expect(cpu.v[13]).toBeLessThan(14);
  let restarts = 0;
  for (let i = 0; i < 2400; i++) {
    press("w", 6);
    if (cpu.delay > 120) {
      restarts++;
      advance(145);
    }
  }
  expect(restarts).toBeGreaterThan(10);
  expect(cpu.stack.length).toBeLessThanOrEqual(3);
});
test("Mini Lights Out starts a puzzle and counts a move", async () => {
  const { cpu, advance, press } = await boot("mini-lights-out");
  advance(50);
  press("1", 15);
  advance(180);
  expect(cpu.waiting).toBe(3);
  const board = cpu.pixels.slice();
  // The ROM rejects hollow tiles. Pick a filled square on the random board.
  const tile = [..."1234qwerasdfzxcv"].find(
    (_, i) => board[(i >> 2) * 8 * 64 + 16 + (i % 4) * 8 + 1 + 64] === 1,
  );
  expect(tile).toBeDefined();
  press(tile, 4);
  advance(100);
  expect(cpu.v[13]).toBe(1);
  expect(cpu.pixels).not.toEqual(board);
});
test("Tank! aims and fires after the intro", async () => {
  const { cpu, advance, press } = await boot("tank");
  advance(440);
  const angle = cpu.v[7];
  press("a", 14);
  expect(cpu.v[7]).toBeGreaterThan(angle);
  const aimed = cpu.v[7];
  press("f", 12);
  expect([cpu.ram[0x2df], cpu.ram[0x2e4]]).toContain(aimed);
});
test("Ghost Escape fixes a bar with X", async () => {
  const { cpu, advance, press } = await boot("ghostEscape");
  advance(56);
  press("x", 7);
  advance(6);
  expect(cpu.v[3]).toBe(2);
});
test("Super Pong serves and moves the paddle", async () => {
  const { cpu, advance, press } = await boot("superpong");
  advance(60);
  expect(cpu.waiting).toBe(14);
  press("e", 3);
  advance(5);
  expect(cpu.waiting).toBeNull();
  const paddle = cpu.v[10];
  press("a", 8);
  expect(cpu.v[10]).toBeLessThan(paddle);
});
test("Tick scores and sounds when Z lands on the target", async () => {
  const { cpu, advance, press } = await boot("tick");
  advance(180);
  for (let i = 0; i < 500; i++) {
    if (cpu.v[6] && cpu.v[7] === 28 && cpu.v[8] === 12) break;
    advance(1);
  }
  press("z", 5);
  expect(cpu.sound).toBeGreaterThan(0);
  expect(cpu.v[0]).toBe(1);
});
