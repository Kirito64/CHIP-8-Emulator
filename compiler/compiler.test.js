import { test, expect } from "bun:test";
import { compile } from "./index.js";
import { Chip8 } from "../cpu.js";
import { examples } from "./examples.js";

const PROFILES = ["octo", "vip", "chip48"];

// Compile, then run on the real CPU until main() returns to the halt loop.
function run(source, { profile = "octo", keys = [], limit = 400000 } = {}) {
  const out = compile(source);
  if (out.error) throw new Error(out.error.line + ":" + out.error.col + " " + out.error.message);
  const cpu = new Chip8(out.bytes, profile);
  for (const k of keys) cpu.key(k, true);
  const halt = out.labels.get(".halt");
  for (let i = 0; i < limit && cpu.pc !== halt; i++) {
    if (i % 30 === 0 || !cpu.step()) cpu.tick();
  }
  expect(cpu.pc).toBe(halt);
  const at = (name, i = 0) => cpu.ram[out.labels.get(name) + i];
  return { cpu, out, at, array: (name, n) => Array.from({ length: n }, (_, i) => at(name, i)) };
}
const error = (source) => compile(source).error;

const VALUES = [0, 1, 2, 3, 5, 7, 8, 9, 100, 127, 128, 129, 200, 254, 255];
const OPS = {
  "+": (a, b) => (a + b) & 255,
  "-": (a, b) => (a - b) & 255,
  "*": (a, b) => (a * b) & 255,
  "/": (a, b) => (b ? Math.floor(a / b) : 0),
  "%": (a, b) => (b ? a % b : a),
  "&": (a, b) => a & b,
  "|": (a, b) => a | b,
  "^": (a, b) => a ^ b,
  "<<": (a, b) => (b >= 8 ? 0 : (a << b) & 255),
  ">>": (a, b) => (b >= 8 ? 0 : a >> b),
  "==": (a, b) => +(a === b),
  "!=": (a, b) => +(a !== b),
  "<": (a, b) => +(a < b),
  "<=": (a, b) => +(a <= b),
  ">": (a, b) => +(a > b),
  ">=": (a, b) => +(a >= b),
  "&&": (a, b) => +!!(a && b),
  "||": (a, b) => +!!(a || b),
};
const names = Object.keys(OPS);

for (const profile of PROFILES)
  test("every operator matches JavaScript on edge values · " + profile, () => {
    // a and b come from an array, so nothing can be folded at compile time.
    const source = (a, b) => `
      byte input[2] = { ${a}, ${b} };
      byte out[${names.length * 2}];
      void main() {
        byte a = input[0], b = input[1];
        ${names.map((op, i) => `out[${i}] = a ${op} b;`).join("\n")}
        ${names.map((op, i) => `if (a ${op} b) out[${names.length + i}] = 1;`).join("\n")}
      }`;
    for (const a of VALUES)
      for (const b of VALUES) {
        const { array } = run(source(a, b), { profile });
        const want = names.map((op) => OPS[op](a, b));
        expect([a, b, array("out", names.length)]).toEqual([a, b, want]);
        expect([a, b, array("out", names.length * 2).slice(names.length)]).toEqual([a, b, want.map((v) => +!!v)]);
      }
  });

test("constants fold at compile time and match runtime arithmetic", () => {
  const source = `byte out[${names.length}];
    void main() { ${names.map((op, i) => `out[${i}] = 200 ${op} 7;`).join(" ")} }`;
  const { array, out } = run(source);
  expect(array("out", names.length)).toEqual(names.map((op) => OPS[op](200, 7)));
  expect(out.listing.some((l) => l.text?.startsWith("SUB"))).toBe(false);
});

test("unary operators, increments and compound assignment", () => {
  const { array } = run(`
    byte out[12];
    byte g = 10;
    void main() {
      byte a = 5;
      out[0] = -a; out[1] = ~a; out[2] = !a; out[3] = !0;
      out[4] = a++; out[5] = a; out[6] = ++a; out[7] = a--;
      g *= 3; g -= 1; g <<= 1; g %= 7; out[8] = g;
      out[9] = 9; out[9] += 250; out[10] = out[9]++; out[11] = out[9];
    }`);
  expect(array("out", 12)).toEqual([251, 250, 0, 1, 5, 6, 7, 7, ((10 * 3 - 1) * 2) % 7, 4, 3, 4]);
});

test("loops, break, continue and short-circuit evaluation", () => {
  const { array } = run(`
    byte out[6];
    byte calls;
    byte touch() { calls++; return 1; }
    void main() {
      byte i, sum = 0;
      for (i = 0; i < 10; i++) { if (i == 3) continue; if (i == 7) break; sum += i; }
      out[0] = sum;
      i = 0; while (1) { i += 3; if (i > 20) break; } out[1] = i;
      i = 0; do { i++; } while (i < 5); out[2] = i;
      if (0 && touch()) out[3] = 9;
      if (1 || touch()) out[4] = 1;
      if (touch() && touch()) out[5] = calls;
    }`);
  expect(array("out", 6)).toEqual([0 + 1 + 2 + 4 + 5 + 6, 21, 5, 0, 1, 2]);
});

test("nested calls keep the caller's scratch registers", () => {
  const { array } = run(`
    byte out[4];
    byte add(byte a, byte b) { return a + b; }
    byte twice(byte v) { return add(v, v); }
    void main() {
      byte x = 4;
      out[0] = 3 + add(add(1, 2), x) * 2;
      out[1] = (x + 1) * (twice(x) + twice(twice(1)));
      out[2] = add(twice(3), add(x, 1)) - twice(2);
      out[3] = x;
    }`);
  expect(array("out", 4)).toEqual([3 + (1 + 2 + 4) * 2, 5 * (8 + 4), 6 + 5 - 4, 4]);
});

test("functions that never run together share registers; callers keep theirs", () => {
  const { out, array } = run(`
    byte out[3];
    byte left(byte a) { byte t = a + 1; return t; }
    byte right(byte b) { byte u = b + 2; return u; }
    byte outer(byte c) { byte keep = c; byte r = left(c) + right(c); return r + keep; }
    void main() { out[0] = outer(10); out[1] = left(1); out[2] = right(1); }`);
  const where = Object.fromEntries(out.variables.map((v) => [v.scope + "." + v.name, v.where]));
  expect(where["left.a"]).toBe(where["right.b"]);
  expect(where["left.a"]).not.toBe(where["outer.c"]);
  expect(array("out", 3)).toEqual([11 + 12 + 10, 2, 3]);
});

test("variables beyond the nine registers spill to memory and still work", () => {
  const vars = Array.from({ length: 14 }, (_, i) => "v" + i);
  const { out, array } = run(`
    byte out[14];
    ${vars.map((v, i) => `byte ${v} = ${i * 3};`).join("\n")}
    void main() {
      ${vars.map((v) => `${v} += 2; ${v} *= 3;`).join("\n")}
      ${vars.map((v, i) => `out[${i}] = ${v}++;`).join("\n")}
    }`);
  expect(out.variables.filter((v) => v.where.startsWith("$")).length).toBe(5);
  expect(array("out", 14)).toEqual(vars.map((_, i) => ((i * 3 + 2) * 3) & 255));
});

for (const profile of PROFILES)
  test("drawing, collisions, digits and keys · " + profile, () => {
    const { cpu, array } = run(`
      sprite dot = { 0x80 };
      byte out[4];
      void main() {
        out[0] = draw(dot, 3, 4);
        out[1] = draw(dot, 3, 4);
        draw(dot, 3, 4);
        draw_number(207, 10, 0);
        out[2] = key(KEY_W);
        out[3] = key(KEY_S);
      }`, { profile, keys: [0x5] });
    expect(array("out", 4)).toEqual([0, 1, 1, 0]);
    expect(cpu.pixels[4 * 64 + 3]).toBe(1);
    const lit = (x0) => cpu.pixels.filter((p, i) => p && i % 64 >= x0 && i % 64 < x0 + 4 && i < 5 * 64).length;
    // Font digits 2, 0 and 7 light 14, 14 and 8 pixels.
    expect([lit(10), lit(15), lit(20)]).toEqual([14, 14, 8]);
  });

test("timers: wait, delay and beep", () => {
  const { at, cpu } = run(`
    byte out[1];
    void main() { wait(3); set_delay(40); beep(9); out[0] = delay(); }`);
  expect(at("out")).toBeGreaterThan(30);
  expect(cpu.sound).toBeGreaterThan(0);
});

test("compile errors point at the right line and explain the limit", () => {
  expect(error("void main() {\n  int x = 3;\n}")).toMatchObject({ line: 2, message: expect.stringContaining("byte") });
  expect(error("void f() { g(); }\nvoid g() { f(); }\nvoid main() { f(); }")).toMatchObject({ line: 2, message: expect.stringContaining("Recursion") });
  expect(error("void main() { x = 1; }").message).toContain("not declared");
  expect(error("byte t[3];\nvoid main() { t[3] = 1; }")).toMatchObject({ line: 2, message: expect.stringContaining("outside") });
  expect(error("void main() { byte a = 300; }").message).toContain("does not fit");
  expect(error("byte f() { return 1; }").message).toContain("main");
  expect(error("void main() { clear(1); }").message).toContain("takes 0");
  expect(error("void main() { byte a = clear(); }").message).toContain("does not give back");
  expect(error("void main() { byte k = random(key(1)); }").message).toContain("constant mask");
  expect(error("void main() { break; }").message).toContain("inside a loop");
  expect(error("sprite big = {1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16};\nvoid main() {}").message).toContain("15 rows");
  expect(error("const byte K = 1;\nvoid main() { K = 2; }").message).toContain("constant");
  const deep = Array.from({ length: 17 }, (_, i) => `void f${i}() { ${i < 16 ? `f${i + 1}();` : ""} }`).reverse().join("\n");
  expect(error(deep + "\nvoid main() { f0(); }").message).toContain("deep");
});

test("an empty function still returns", () => {
  const { at } = run(`byte out[1];\nvoid nothing() {}\nvoid main() { nothing(); out[0] = 7; }`);
  expect(at("out")).toBe(7);
});

test("every example compiles and fits", () => {
  for (const example of examples) {
    const out = compile(example.source);
    expect([example.title, out.error]).toEqual([example.title, undefined]);
  }
});
