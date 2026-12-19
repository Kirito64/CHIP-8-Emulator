import { test, expect } from "bun:test";
import { Debugger, disassemble } from "./debugger.js";
import { Chip8 } from "./cpu.js";
import { profiles } from "./profiles.js";
function setup() {
  return new Debugger(
    new Chip8([0x22, 4, 0x12, 2, 0x22, 8, 0, 238, 0x60, 1, 0, 238]),
  );
}
test("nested step over and out", () => {
  const d = setup();
  d.resume("over");
  expect(d.frame(20)).toBe("Step complete");
  expect(d.cpu.pc).toBe(514);
  expect(d.history.map((h) => h.pc)).toEqual([518, 522, 520, 516, 512]);
  const e = setup();
  e.step();
  e.step();
  e.resume("out");
  expect(e.frame(10)).toBe("Step complete");
  expect(e.cpu.stack).toEqual([514]);
  expect(e.cpu.pc).toBe(518);
});
test("breakpoints interrupt over, resume once, bounded history", () => {
  const d = setup();
  d.breakpoints.add(520);
  d.resume("over");
  expect(d.frame(20)).toContain("Breakpoint");
  expect(d.cpu.v[0]).toBe(0);
  d.breakpoints.add(514);
  d.resume();
  d.frame(20);
  expect(d.cpu.pc).toBe(514);
  d.resume();
  expect(d.frame(20)).toContain("Breakpoint");
  d.breakpoints.clear();
  d.frame(10000);
  expect(d.history.length).toBe(32);
});
test("profile aware disassembly", () => {
  expect(disassemble(0x8126, profiles.vip)).toBe("SHR V1, V2");
  expect(disassemble(0x8126, profiles.chip48)).toBe("SHR V1, V1");
  expect(disassemble(0x2abc, profiles.vip)).toBe("CALL $ABC");
});
