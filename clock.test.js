import { test, expect } from "bun:test";
import { Clock } from "./clock.js";
import { Chip8 } from "./cpu.js";
import { Debugger } from "./debugger.js";
import { bundledProfile } from "./profiles.js";
for (const refresh of [30, 60, 90, 120, 144])
  test("60 Hz timers at " + refresh + " Hz display refresh", () => {
    const clock = new Clock();
    const cpu = new Chip8([0x70, 1, 0x12, 0]);
    cpu.sound = cpu.delay = 180;
    for (let i = 0; i < refresh * 2; i++) {
      const ticks = clock.advance(
        ((i + 1) * 1000) / refresh - (i * 1000) / refresh,
      );
      for (let t = 0; t < ticks; t++) {
        cpu.tick();
        for (let j = 0; j < 12; j++) cpu.step();
      }
    }
    expect([cpu.delay, cpu.sound, cpu.v[0]]).toEqual([60, 60, 720 % 256]);
  });
test("scheduling bounds long stalls", () => {
  const c = new Clock();
  expect(c.advance(30000)).toBe(6);
  expect(c.advance(0)).toBe(0);
});
for (const name of ["fishie.ch8", "blinky"])
  test(
    name + " runs with bounded history for 30 simulated minutes",
    async () => {
      const cpu = new Chip8(await Bun.file(name).bytes(), bundledProfile(name));
      const debug = new Debugger(cpu);
      for (let t = 0; t < 30 * 60 * 60; t++) {
        cpu.tick();
        if (name === "blinky" && t % 180 === 0) cpu.key(15, true);
        if (t % 180 === 30) cpu.key(15, false);
        debug.frame(12);
      }
      expect(debug.history.length).toBe(32);
      expect(cpu.stack.length).toBeLessThanOrEqual(16);
      expect(cpu.pc).toBeLessThan(4095);
    },
  );
