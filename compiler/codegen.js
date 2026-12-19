// Stage 3: walk the syntax tree and emit CHIP-8 instructions.
//
// Registers: V1-V9 hold variables, VA-VE hold expression temporaries, V0 is
// scratch (memory access goes through it) and carries return values, VF is
// the hardware flag. Every emitted instruction behaves the same under all
// compatibility quirks: shifts use VX = VY, I is set before each memory
// access, and VF is never read after a logic operation.
import { CompileError } from "./lexer.js";

const VAR_REGS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const TEMP_REGS = [10, 11, 12, 13, 14];
const MAX_STACK = 16;
export const KEYS = {
  KEY_1: 0x1, KEY_2: 0x2, KEY_3: 0x3, KEY_4: 0xc,
  KEY_Q: 0x4, KEY_W: 0x5, KEY_E: 0x6, KEY_R: 0xd,
  KEY_A: 0x7, KEY_S: 0x8, KEY_D: 0x9, KEY_F: 0xe,
  KEY_Z: 0xa, KEY_X: 0x0, KEY_C: 0xb, KEY_V: 0xf,
};
// Argument counts and whether the call gives back a value.
export const BUILTINS = {
  clear: { args: [0] },
  draw: { args: [3], value: true },
  draw_digit: { args: [3] },
  draw_number: { args: [3] },
  key: { args: [1], value: true },
  wait_key: { args: [0], value: true },
  random: { args: [0, 1], value: true },
  wait: { args: [1] },
  set_delay: { args: [1] },
  delay: { args: [0], value: true },
  beep: { args: [1] },
};
const COMPARE = ["==", "!=", "<", "<=", ">", ">="];
const ALU = ["LD", "OR", "AND", "XOR", "ADD", "SUB", "SHR", "SUBN"];
const R = (r) => "V" + r.toString(16).toUpperCase();
const $ = (n) => "$" + n.toString(16).toUpperCase().padStart(2, "0");
const err = (message, at) => new CompileError(message, at);

export function generate(ast) {
  const code = [];
  const data = [];
  let line = 1;
  let labelCount = 0;
  const newLabel = (kind) => "." + kind + ++labelCount;

  // ---- Instruction emitters. Each pushes one 16-bit instruction. ----
  const emit = (op, text, ref, offset = 0) =>
    code.push({ op, text, ref, offset, line });
  const label = (name) => code.push({ label: name });
  const comment = (text) => code.push({ comment: text });
  const cls = () => emit(0x00e0, "CLS");
  const ret = () => emit(0x00ee, "RET");
  const jp = (l) => emit(0x1000, "JP " + l, l);
  const call = (l) => emit(0x2000, "CALL " + l, l);
  const seImm = (x, k) => emit(0x3000 | (x << 8) | k, "SE " + R(x) + ", " + $(k));
  const sneImm = (x, k) => emit(0x4000 | (x << 8) | k, "SNE " + R(x) + ", " + $(k));
  const seReg = (x, y) => emit(0x5000 | (x << 8) | (y << 4), "SE " + R(x) + ", " + R(y));
  const sneReg = (x, y) => emit(0x9000 | (x << 8) | (y << 4), "SNE " + R(x) + ", " + R(y));
  const ldImm = (x, k) => emit(0x6000 | (x << 8) | k, "LD " + R(x) + ", " + $(k));
  const addImm = (x, k) => emit(0x7000 | (x << 8) | k, "ADD " + R(x) + ", " + $(k));
  const alu = (n, x, y) =>
    emit(0x8000 | (x << 8) | (y << 4) | n, (n === 14 ? "SHL" : ALU[n]) + " " + R(x) + ", " + R(y));
  const ldI = (l, offset = 0) =>
    emit(0xa000, "LD I, " + l + (offset ? " + " + offset : ""), l, offset);
  const rnd = (x, k) => emit(0xc000 | (x << 8) | k, "RND " + R(x) + ", " + $(k));
  const drw = (x, y, n) => emit(0xd000 | (x << 8) | (y << 4) | n, "DRW " + R(x) + ", " + R(y) + ", " + n);
  const skp = (x) => emit(0xe09e | (x << 8), "SKP " + R(x));
  const sknp = (x) => emit(0xe0a1 | (x << 8), "SKNP " + R(x));
  const fx = (x, low, text) => emit(0xf000 | (x << 8) | low, text);
  const loadV0 = () => fx(0, 0x65, "LD V0, [I]");
  const storeV0 = () => fx(0, 0x55, "LD [I], V0");

  // ---- Temporaries: a tiny register allocator for VA-VE. ----
  const busy = new Set();
  function alloc(at) {
    const r = TEMP_REGS.find((t) => !busy.has(t));
    if (r === undefined)
      throw err("This expression needs more than 5 scratch registers. Split it into smaller statements", at);
    busy.add(r);
    return { reg: r, temp: true };
  }
  const release = (op) => op?.temp && busy.delete(op.reg);
  // An operand is { imm } for a known constant or { reg, temp } for a register.
  function toReg(op, at) {
    if (op.imm === undefined) return op;
    const t = alloc(at);
    ldImm(t.reg, op.imm);
    return t;
  }
  function toTemp(op, at) {
    if (op.temp) return op;
    const t = alloc(at);
    if (op.imm !== undefined) ldImm(t.reg, op.imm);
    else alu(0, t.reg, op.reg);
    return t;
  }
  // Consumed at once, so a constant can borrow scratch V0 instead of a temp.
  function scratch(op) {
    if (op.imm === undefined) return op.reg;
    ldImm(0, op.imm);
    return 0;
  }

  // ---- Symbols and scopes ----
  const globals = new Map(Object.entries(KEYS).map(([k, v]) => [k, { kind: "const", value: v }]));
  let scope = { names: globals, parent: null };
  function lookup(name) {
    for (let s = scope; s; s = s.parent) if (s.names.has(name)) return s.names.get(name);
  }
  function declare(name, symbol, at, names = scope.names) {
    if (BUILTINS[name]) throw err("“" + name + "” is a built-in function and cannot be redefined", at);
    if (names.has(name))
      throw err("“" + name + "” is already " + (KEYS[name] !== undefined ? "a built-in key name" : "declared" + (names.get(name).at ? " on line " + names.get(name).at.line : "")), at);
    names.set(name, { ...symbol, at });
  }
  const pushScope = () => (scope = { names: new Map(), parent: scope });
  const popScope = () => (scope = scope.parent);

  // Evaluate an expression at compile time, or return undefined.
  function constant(node) {
    switch (node.kind) {
      case "number":
        return node.value;
      case "name": {
        const s = lookup(node.name);
        return s?.kind === "const" ? s.value : undefined;
      }
      case "unary": {
        const a = constant(node.arg);
        if (a === undefined) return undefined;
        return node.op === "-" ? (256 - a) & 255 : node.op === "~" ? ~a & 255 : Number(!a);
      }
      case "binary": {
        const a = constant(node.left), b = constant(node.right);
        if (a === undefined || b === undefined) return undefined;
        if ((node.op === "/" || node.op === "%") && b === 0) throw err("Division by zero", node.at);
        return fold(node.op, a, b);
      }
      case "logical": {
        const a = constant(node.left);
        if (a === undefined) return undefined;
        if (node.op === "&&" ? !a : a) return Number(Boolean(a));
        const b = constant(node.right);
        return b === undefined ? undefined : Number(Boolean(b));
      }
    }
  }

  // ---- Pass 1: global declarations ----
  const functions = new Map();
  const globalVars = [];
  for (const g of ast.globals) {
    line = g.at.line;
    if (g.kind === "var" && g.constant) {
      const value = constant(g.init);
      if (value === undefined) throw err("A constant's value must be known when compiling, like 5 or WIDTH - 8", g.at);
      declare(g.name, { kind: "const", value }, g.at);
    } else if (g.kind === "var") {
      const init = g.init ? constant(g.init) : 0;
      if (init === undefined) throw err("Global variables start with a constant value. Set it inside main() instead", g.at);
      const symbol = { kind: "var", name: g.name, init };
      declare(g.name, symbol, g.at);
      globalVars.push(globals.get(g.name));
    } else {
      const size = g.size ? constant(g.size) : g.init.length;
      if (size === undefined) throw err("Array sizes must be constants", g.at);
      const values = (g.init ?? []).map((v) => {
        const c = constant(v);
        if (c === undefined) throw err("Array and sprite values must be constants", v.at);
        return c;
      });
      if (g.sprite && (size < 1 || size > 15))
        throw err("A sprite has 1 to 15 rows, but “" + g.name + "” has " + size, g.at);
      if (size < 1 || size > 256) throw err("Arrays hold 1 to 256 bytes", g.at);
      if (values.length > size) throw err("“" + g.name + "” holds " + size + " bytes but is given " + values.length, g.at);
      const bytes = new Array(size).fill(0);
      bytes.splice(0, values.length, ...values);
      declare(g.name, { kind: "array", label: g.name, size, sprite: g.sprite }, g.at);
      data.push({ label: g.name, bytes, text: (g.sprite ? "sprite " : "array ") + g.name, line: g.at.line });
    }
  }
  for (const f of ast.functions) {
    declare(f.name, { kind: "function" }, f.at);
    functions.set(f.name, f);
  }
  const main = functions.get("main");
  if (!main) throw err("Every program needs a “void main() { … }” function where it starts", { line: 1, col: 1 });
  if (main.params.length) throw err("main() takes no parameters", main.at);

  // ---- Pass 2: call graph, recursion check and register allocation ----
  function walk(node, visit) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, visit));
    if (node.kind) visit(node);
    for (const [key, value] of Object.entries(node)) if (key !== "at") walk(value, visit);
  }
  for (const f of functions.values()) {
    f.locals = [];
    f.calls = [];
    walk(f.body, (n) => {
      if (n.kind === "local" && !n.constant) f.locals.push(n);
      if (n.kind === "call" && functions.has(n.name)) f.calls.push(n);
    });
  }
  // Depth-first search. A call back into a function still on the path is recursion.
  const order = [];
  const state = new Map();
  function visit(f, path) {
    if (state.get(f) === "done") return;
    state.set(f, "active");
    for (const c of f.calls) {
      const g = functions.get(c.name);
      if (state.get(g) === "active") {
        const cycle = [...path.slice(path.indexOf(g)), g].map((h) => h.name + "()").join(" → ");
        throw err("Recursion is not supported (" + cycle + "). Each function keeps its variables in fixed registers, so a second copy would overwrite the first", c.at);
      }
      visit(g, [...path, g]);
    }
    state.set(f, "done");
    order.unshift(f);
  }
  for (const f of functions.values()) visit(f, [f]);
  // order now lists callers before callees.
  const ancestors = new Map(order.map((f) => [f, new Set()]));
  const depth = new Map([[main, 1]]); // the start code's CALL main is one stack entry
  for (const f of order)
    for (const c of f.calls) {
      const g = functions.get(c.name);
      for (const a of [f, ...ancestors.get(f)]) ancestors.get(g).add(a);
      if (depth.has(f)) {
        const d = depth.get(f) + 1;
        if (d > MAX_STACK) throw err("Calls nest more than " + MAX_STACK + " deep, which overflows the CHIP-8 return stack", c.at);
        depth.set(g, Math.max(depth.get(g) ?? 0, d));
      }
    }

  const variables = [];
  const memLabels = new Set();
  function place(owner, name, init, used, forbidden) {
    const reg = VAR_REGS.find((r) => !forbidden.has(r) && !used.has(r));
    if (reg !== undefined) {
      used.add(reg);
      variables.push({ scope: owner, name, where: R(reg) });
      return { reg };
    }
    let mem = owner === "global" ? name : owner + "." + name;
    while (memLabels.has(mem)) mem += "'";
    memLabels.add(mem);
    data.push({ label: mem, bytes: [init], text: "variable " + (owner === "global" ? "" : owner + "() ") + name });
    variables.push({ scope: owner, name, where: mem });
    return { mem };
  }
  const globalRegs = new Set();
  for (const g of globalVars) g.loc = place("global", g.name, g.init, globalRegs, new Set());
  const regsOf = new Map();
  for (const f of order) {
    const forbidden = new Set(globalRegs);
    for (const a of ancestors.get(f)) for (const r of regsOf.get(a)) forbidden.add(r);
    const used = new Set();
    f.paramLocs = f.params.map((p) => place(f.name, p.value, 0, used, forbidden));
    for (const l of f.locals) l.loc = place(f.name, l.name, 0, used, forbidden);
    regsOf.set(f, used);
  }

  // ---- Variable access ----
  function variable(node) {
    const s = lookup(node.name);
    if (!s) throw err("“" + node.name + "” is not declared", node.at);
    if (s.kind === "array") throw err("“" + node.name + "” is an array: use " + node.name + "[index]", node.at);
    if (s.kind === "function") throw err(node.name + " is a function: call it with " + node.name + "()", node.at);
    return s;
  }
  function array(node) {
    const s = lookup(node.name);
    if (!s) throw err("“" + node.name + "” is not declared", node.at);
    if (s.kind !== "array") throw err("“" + node.name + "” is not an array", node.at);
    return s;
  }
  function read(loc, at) {
    if (loc.reg !== undefined) return { reg: loc.reg, temp: false };
    ldI(loc.mem);
    loadV0();
    const t = alloc(at);
    alu(0, t.reg, 0);
    return t;
  }
  function store(loc, op) {
    if (loc.reg !== undefined) {
      if (op.imm !== undefined) ldImm(loc.reg, op.imm);
      else if (op.reg !== loc.reg) alu(0, loc.reg, op.reg);
      return;
    }
    if (op.imm !== undefined) ldImm(0, op.imm);
    else alu(0, 0, op.reg);
    ldI(loc.mem);
    storeV0();
  }
  // Point I at arr[index]. Constant indexes are checked against the size.
  function pointAt(arr, index, at) {
    if (index.imm !== undefined) {
      if (index.imm >= arr.size) throw err("Index " + index.imm + " is outside “" + arr.label + "”, which has " + arr.size + " bytes", at);
      ldI(arr.label, index.imm);
    } else {
      ldI(arr.label);
      fx(index.reg, 0x1e, "ADD I, " + R(index.reg));
    }
  }

  // ---- Arithmetic ----
  function shiftBy(x, op, amount) {
    const n = op === "<<" ? 14 : 6;
    if (amount.imm !== undefined) {
      if (amount.imm >= 8) ldImm(x, 0);
      else for (let i = 0; i < amount.imm; i++) alu(n, x, x);
      return;
    }
    const top = newLabel("shift"), end = newLabel("shifted");
    alu(0, 0, amount.reg);
    label(top);
    sneImm(0, 0);
    jp(end);
    alu(n, x, x);
    addImm(0, 0xff);
    jp(top);
    label(end);
  }
  // x = x <op> value, done in place on register x.
  function applyInPlace(x, op, v) {
    if (op === "<<" || op === ">>") return shiftBy(x, op, v);
    if (v.imm !== undefined) {
      if (op === "+") return v.imm && addImm(x, v.imm);
      if (op === "-") return v.imm && addImm(x, (256 - v.imm) & 255);
      ldImm(0, v.imm);
      return alu({ "&": 2, "|": 1, "^": 3 }[op], x, 0);
    }
    alu({ "+": 4, "-": 5, "&": 2, "|": 1, "^": 3 }[op], x, v.reg);
  }
  function binop(op, left, right, at) {
    if (left.imm !== undefined && right.imm !== undefined) {
      if ((op === "/" || op === "%") && right.imm === 0) throw err("Division by zero", at);
      return { imm: fold(op, left.imm, right.imm) };
    }
    // Put a constant or a reusable temporary on the left of commutative operators.
    if (["+", "&", "|", "^", "*"].includes(op) && (left.imm !== undefined || (right.temp && !left.temp)))
      [left, right] = [right, left];
    if (op === "*") return multiply(left, right, at);
    if (op === "/" || op === "%") return divide(op, left, right, at);
    const t = toTemp(left, at);
    applyInPlace(t.reg, op, right);
    release(right);
    return t;
  }
  // Shift-and-add: for each of the 8 bits of k, add m when the bit is set.
  function multiply(left, right, at) {
    if (right.imm !== undefined) {
      if (right.imm === 0) return release(left), { imm: 0 };
      if (right.imm === 1) return left;
      const power = Math.log2(right.imm);
      if (Number.isInteger(power)) {
        const t = toTemp(left, at);
        shiftBy(t.reg, "<<", { imm: power });
        return t;
      }
    }
    const m = toTemp(left, at), k = toTemp(right, at), p = alloc(at);
    const top = newLabel("mul");
    ldImm(p.reg, 0);
    ldImm(0, 8);
    label(top);
    alu(6, k.reg, k.reg); // VF = lowest bit of k
    seImm(15, 0);
    alu(4, p.reg, m.reg);
    alu(14, m.reg, m.reg);
    addImm(0, 0xff);
    seImm(0, 0);
    jp(top);
    release(m);
    release(k);
    return p;
  }
  // Restoring long division, one quotient bit per round. q starts as the
  // dividend and ends as the quotient; r collects the remainder.
  function divide(op, left, right, at) {
    if (right.imm !== undefined) {
      if (right.imm === 0) throw err("Division by zero", at);
      if (right.imm === 1) return op === "/" ? left : (release(left), { imm: 0 });
      const power = Math.log2(right.imm);
      if (Number.isInteger(power)) {
        const t = toTemp(left, at);
        if (op === "/") shiftBy(t.reg, ">>", { imm: power });
        else applyInPlace(t.reg, "&", { imm: right.imm - 1 });
        return t;
      }
    }
    const q = toTemp(left, at), d = toReg(right, at), r = alloc(at), c = alloc(at);
    const top = newLabel("div"), big = newLabel("divbig"), zero = newLabel("divzero"), end = newLabel("divend");
    sneImm(d.reg, 0);
    jp(zero);
    // A divisor of 128 or more fits at most once. Handling it apart keeps r
    // below 128 in the loop, so shifting r left never loses a bit.
    alu(0, c.reg, d.reg);
    alu(14, c.reg, c.reg);
    seImm(15, 0);
    jp(big);
    ldImm(r.reg, 0);
    ldImm(0, 8);
    label(top);
    alu(14, q.reg, q.reg); // VF = top bit of q
    alu(0, c.reg, 15);
    alu(14, r.reg, r.reg);
    alu(1, r.reg, c.reg); // r = r * 2 + that bit
    alu(5, r.reg, d.reg); // try r - d; VF = 1 if it fit
    alu(0, c.reg, 15);
    seImm(c.reg, 0);
    addImm(q.reg, 1);
    sneImm(c.reg, 0);
    alu(4, r.reg, d.reg); // it did not fit: undo
    addImm(0, 0xff);
    seImm(0, 0);
    jp(top);
    jp(end);
    label(big);
    alu(0, r.reg, q.reg);
    alu(5, r.reg, d.reg);
    alu(0, c.reg, 15);
    sneImm(c.reg, 0);
    jp(zero);
    ldImm(q.reg, 1);
    jp(end);
    label(zero);
    alu(0, r.reg, q.reg);
    ldImm(q.reg, 0);
    label(end);
    release(c);
    release(d);
    if (op === "/") return release(r), q;
    return release(q), r;
  }

  // ---- Expressions ----
  function genExpr(node, discard = false) {
    const result = expr(node, discard);
    if (discard) {
      release(result);
      return null;
    }
    return result;
  }
  function expr(node, discard) {
    line = node.at?.line ?? line;
    const c = constant(node);
    if (c !== undefined) return { imm: c };
    switch (node.kind) {
      case "name": {
        const s = variable(node);
        if (s.kind !== "var") throw err("Internal: unknown symbol " + node.name, node.at);
        return read(s.loc, node.at);
      }
      case "index": {
        const arr = array(node);
        const index = genExpr(node.index);
        pointAt(arr, index, node.at);
        release(index);
        if (discard) return null;
        loadV0();
        const t = alloc(node.at);
        alu(0, t.reg, 0);
        return t;
      }
      case "call":
        return genCall(node, discard);
      case "assign":
        return genAssign(node.target, node.op, node.value, node.at);
      case "prefix":
      case "postfix": {
        const one = { kind: "number", value: 1, at: node.at };
        const updated = genAssign(node.target, node.op === "++" ? "+=" : "-=", one, node.at);
        if (node.kind === "prefix" || discard) return updated;
        const old = toTemp(updated, node.at);
        addImm(old.reg, node.op === "++" ? 0xff : 1);
        return old;
      }
      case "unary": {
        if (node.op === "!") return materialize(node);
        const t = toTemp(genExpr(node.arg), node.at);
        ldImm(0, node.op === "-" ? 0 : 0xff);
        alu(node.op === "-" ? 7 : 3, t.reg, 0); // -x is 0 - x, ~x is x ^ 255
        return t;
      }
      case "logical":
        return materialize(node);
      case "binary": {
        if (COMPARE.includes(node.op)) return materialize(node);
        const left = genExpr(node.left);
        const right = genExpr(node.right);
        return binop(node.op, left, right, node.at);
      }
    }
    throw err("Internal: cannot compile " + node.kind, node.at);
  }
  // Turn a condition into the value 1 or 0.
  function materialize(node) {
    const t = alloc(node.at);
    const skip = newLabel("false");
    ldImm(t.reg, 0);
    genBranch(node, skip, false);
    ldImm(t.reg, 1);
    label(skip);
    return t;
  }

  function genAssign(target, op, valueNode, at) {
    const base = op === "=" ? null : op.slice(0, -1);
    if (target.kind === "name") {
      const s = variable(target);
      if (s.kind === "const") throw err("“" + target.name + "” is a constant and cannot change", at);
      if (base === null) {
        const v = genExpr(valueNode);
        store(s.loc, v);
        return v;
      }
      // Registers can be updated in place: x += 1 is a single ADD.
      if (s.loc.reg !== undefined && !["*", "/", "%"].includes(base)) {
        const v = genExpr(valueNode);
        applyInPlace(s.loc.reg, base, v);
        release(v);
        return { reg: s.loc.reg, temp: false };
      }
      const current = read(s.loc, at);
      const result = binop(base, current, genExpr(valueNode), at);
      store(s.loc, result);
      return result;
    }
    const arr = array(target);
    const index = genExpr(target.index);
    let result;
    if (base === null) result = genExpr(valueNode);
    else {
      pointAt(arr, index, at);
      loadV0();
      const current = alloc(at);
      alu(0, current.reg, 0);
      result = binop(base, current, genExpr(valueNode), at);
    }
    // I is set last: evaluating the value may have moved it.
    pointAt(arr, index, at);
    if (result.imm !== undefined) ldImm(0, result.imm);
    else alu(0, 0, result.reg);
    storeV0();
    release(index);
    return result;
  }

  // Jump to target when the condition is true (or false), else fall through.
  function genBranch(node, target, whenTrue) {
    line = node.at?.line ?? line;
    const c = constant(node);
    if (c !== undefined) {
      if (Boolean(c) === whenTrue) jp(target);
      return;
    }
    if (node.kind === "unary" && node.op === "!") return genBranch(node.arg, target, !whenTrue);
    if (node.kind === "logical") {
      const and = node.op === "&&";
      if (and !== whenTrue) {
        genBranch(node.left, target, whenTrue);
        genBranch(node.right, target, whenTrue);
      } else {
        const skip = newLabel(and ? "and" : "or");
        genBranch(node.left, skip, !whenTrue);
        genBranch(node.right, target, whenTrue);
        label(skip);
      }
      return;
    }
    if (node.kind === "binary" && COMPARE.includes(node.op)) {
      let left = genExpr(node.left), right = genExpr(node.right), op = node.op;
      if (op === "==" || op === "!=") {
        if (left.imm !== undefined) [left, right] = [right, left];
        // The skip instruction hops over the jump when we should stay.
        const jumpIfEqual = (op === "==") === whenTrue;
        if (right.imm !== undefined) (jumpIfEqual ? sneImm : seImm)(left.reg, right.imm);
        else (jumpIfEqual ? sneReg : seReg)(left.reg, right.reg);
      } else {
        if (op === ">" || op === "<=") {
          [left, right] = [right, left];
          op = op === ">" ? "<" : ">=";
        }
        // Compute left - right in V0: VF is 1 when there is no borrow, i.e. left >= right.
        if (right.imm !== undefined) {
          ldImm(0, right.imm);
          alu(7, 0, left.reg);
        } else {
          if (left.imm !== undefined) ldImm(0, left.imm);
          else alu(0, 0, left.reg);
          alu(5, 0, right.reg);
        }
        sneImm(15, (op === ">=") === whenTrue ? 1 : 0);
      }
      release(left);
      release(right);
      jp(target);
      return;
    }
    if (node.kind === "call" && node.name === "key" && !functions.has("key")) {
      checkArgs(node);
      const k = genExpr(node.args[0]);
      (whenTrue ? sknp : skp)(scratch(k));
      release(k);
      jp(target);
      return;
    }
    const v = toReg(genExpr(node), node.at);
    (whenTrue ? seImm : sneImm)(v.reg, 0);
    release(v);
    jp(target);
  }

  // ---- Calls ----
  const saveAreas = new Set();
  let current = null;
  function checkArgs(node) {
    const spec = BUILTINS[node.name];
    if (!spec.args.includes(node.args.length))
      throw err(node.name + "() takes " + spec.args.join(" or ") + " argument" + (spec.args.at(-1) === 1 ? "" : "s") + ", not " + node.args.length, node.at);
  }
  function genCall(node, discard) {
    const f = functions.get(node.name);
    if (f) return callFunction(f, node, discard);
    if (!BUILTINS[node.name]) {
      const s = lookup(node.name);
      throw err(s ? "“" + node.name + "” is not a function" : "Unknown function " + node.name + "()", node.at);
    }
    checkArgs(node);
    if (!discard && !BUILTINS[node.name].value) throw err(node.name + "() does not give back a value", node.at);
    return builtin(node, discard);
  }
  function callFunction(f, node, discard) {
    if (node.args.length !== f.params.length)
      throw err(f.name + "() takes " + f.params.length + " argument" + (f.params.length === 1 ? "" : "s") + ", not " + node.args.length, node.at);
    if (!discard && f.returns === "void") throw err(f.name + "() is void, so it does not give back a value", node.at);
    // Temporaries in use now belong to the surrounding expression. The callee
    // uses the same VA-VE, so park them in this function's save area.
    const live = [...busy].sort((a, b) => a - b);
    const values = node.args.map((a) => genExpr(a));
    values.forEach((v, i) => store(f.paramLocs[i], v));
    values.forEach(release);
    const area = ".save." + current.name;
    for (const r of live) {
      saveAreas.add(area);
      alu(0, 0, r);
      ldI(area, r - TEMP_REGS[0]);
      storeV0();
    }
    call(f.name);
    let result = null;
    if (!discard) {
      result = alloc(node.at);
      alu(0, result.reg, 0); // return values arrive in V0
    }
    for (const r of live) {
      ldI(area, r - TEMP_REGS[0]);
      loadV0();
      alu(0, r, 0);
    }
    return result;
  }
  let usesBcd = false;
  function builtin(node, discard) {
    const [a, b, c] = node.args;
    const at = node.at;
    switch (node.name) {
      case "clear":
        cls();
        return null;
      case "draw": {
        if (a.kind !== "name" || lookup(a.name)?.kind !== "array")
          throw err("draw() takes a sprite name first, like draw(ball, x, y)", a.at);
        const s = lookup(a.name);
        if (s.size > 15) throw err("A sprite has at most 15 rows, but “" + a.name + "” has " + s.size, a.at);
        const x = toReg(genExpr(b), at), y = toReg(genExpr(c), at);
        ldI(s.label);
        drw(x.reg, y.reg, s.size);
        release(x);
        release(y);
        if (discard) return null;
        const t = alloc(at);
        alu(0, t.reg, 15); // VF = 1 when a lit pixel was turned off
        return t;
      }
      case "draw_digit": {
        const d = genExpr(a);
        const x = toReg(genExpr(b), at), y = toReg(genExpr(c), at);
        const r = scratch(d);
        fx(r, 0x29, "LD F, " + R(r));
        drw(x.reg, y.reg, 5);
        [d, x, y].forEach(release);
        return null;
      }
      case "draw_number": {
        usesBcd = true;
        const n = toReg(genExpr(a), at), x = toTemp(genExpr(b), at), y = toReg(genExpr(c), at);
        ldI(".digits");
        fx(n.reg, 0x33, "LD B, " + R(n.reg)); // hundreds, tens, ones
        for (let k = 0; k < 3; k++) {
          ldI(".digits", k);
          loadV0();
          fx(0, 0x29, "LD F, V0");
          drw(x.reg, y.reg, 5);
          if (k < 2) addImm(x.reg, 5);
        }
        [n, x, y].forEach(release);
        return null;
      }
      case "key": {
        const k = genExpr(a);
        if (discard) return k;
        const t = alloc(at);
        const r = scratch(k);
        ldImm(t.reg, 0);
        sknp(r);
        ldImm(t.reg, 1);
        release(k);
        return t;
      }
      case "wait_key": {
        const t = discard ? { reg: 0 } : alloc(at);
        fx(t.reg, 0x0a, "LD " + R(t.reg) + ", K");
        return discard ? null : t;
      }
      case "random": {
        const mask = a ? constant(a) : 255;
        if (mask === undefined) throw err("random() takes a constant mask, like random(63) for 0-63", a.at);
        const t = alloc(at);
        rnd(t.reg, mask);
        return t;
      }
      case "delay": {
        const t = alloc(at);
        fx(t.reg, 0x07, "LD " + R(t.reg) + ", DT");
        return t;
      }
      case "wait":
      case "set_delay":
      case "beep": {
        const v = genExpr(a);
        const r = scratch(v);
        if (node.name === "beep") fx(r, 0x18, "LD ST, " + R(r));
        else fx(r, 0x15, "LD DT, " + R(r));
        release(v);
        if (node.name === "wait") {
          const top = newLabel("wait");
          label(top);
          fx(0, 0x07, "LD V0, DT");
          seImm(0, 0);
          jp(top);
        }
        return null;
      }
    }
  }

  // ---- Statements ----
  const loops = [];
  function genStatement(node) {
    line = node.at.line;
    switch (node.kind) {
      case "block":
        pushScope();
        node.body.forEach(genStatement);
        popScope();
        break;
      case "group":
        for (const d of node.body) {
          line = d.at.line;
          if (d.constant) {
            const value = constant(d.init);
            if (value === undefined) throw err("A constant's value must be known when compiling", d.at);
            declare(d.name, { kind: "const", value }, d.at);
          } else {
            const v = d.init ? genExpr(d.init) : { imm: 0 };
            store(d.loc, v);
            release(v);
            declare(d.name, { kind: "var", loc: d.loc }, d.at);
          }
        }
        break;
      case "empty":
        break;
      case "expr":
        genExpr(node.expr, true);
        break;
      case "if": {
        const otherwise = newLabel("else"), end = newLabel("endif");
        genBranch(node.cond, node.otherwise ? otherwise : end, false);
        genStatement(node.then);
        if (node.otherwise) {
          jp(end);
          label(otherwise);
          genStatement(node.otherwise);
        }
        label(end);
        break;
      }
      case "while": {
        const top = newLabel("while"), end = newLabel("endwhile");
        label(top);
        genBranch(node.cond, end, false);
        loops.push({ brk: end, cont: top });
        genStatement(node.body);
        loops.pop();
        jp(top);
        label(end);
        break;
      }
      case "do": {
        const top = newLabel("do"), cont = newLabel("docheck"), end = newLabel("enddo");
        label(top);
        loops.push({ brk: end, cont });
        genStatement(node.body);
        loops.pop();
        label(cont);
        genBranch(node.cond, top, true);
        label(end);
        break;
      }
      case "for": {
        const top = newLabel("for"), cont = newLabel("forstep"), end = newLabel("endfor");
        pushScope();
        if (node.init) genStatement(node.init);
        label(top);
        if (node.cond) genBranch(node.cond, end, false);
        loops.push({ brk: end, cont });
        genStatement(node.body);
        loops.pop();
        label(cont);
        if (node.step) genExpr(node.step, true);
        jp(top);
        label(end);
        popScope();
        break;
      }
      case "break":
      case "continue": {
        const loop = loops.at(-1);
        if (!loop) throw err("“" + node.kind + "” must be inside a loop", node.at);
        jp(node.kind === "break" ? loop.brk : loop.cont);
        break;
      }
      case "return": {
        if (node.value && current.returns === "void") throw err(current.name + "() is void, so return takes no value", node.at);
        if (!node.value && current.returns === "byte") throw err(current.name + "() must return a byte value", node.at);
        if (node.value) {
          const v = genExpr(node.value);
          store({ reg: 0 }, v);
          release(v);
        }
        ret();
        break;
      }
      default:
        throw err("Internal: unknown statement " + node.kind, node.at);
    }
    if (busy.size) throw err("Internal: scratch registers leaked", node.at);
  }

  // ---- Program layout ----
  label(".start");
  comment("start: set global variables, run main(), then stop");
  for (const g of globalVars) {
    line = g.at.line;
    if (g.loc.reg !== undefined && g.init) ldImm(g.loc.reg, g.init);
  }
  line = main.at.line;
  call("main");
  label(".halt");
  jp(".halt");
  for (const f of ast.functions) {
    current = f;
    line = f.at.line;
    label(f.name);
    const vars = variables.filter((v) => v.scope === f.name).map((v) => v.name + " → " + v.where);
    comment(f.name + "()" + (vars.length ? ": " + vars.join(", ") : ""));
    pushScope();
    f.params.forEach((p, i) => declare(p.value, { kind: "var", loc: f.paramLocs[i] }, p));
    genStatement(f.body);
    popScope();
    line = f.body.at.line;
    if (code.at(-1).op !== 0x00ee) {
      if (f.returns === "byte") ldImm(0, 0);
      ret();
    }
  }
  if (usesBcd) data.push({ label: ".digits", bytes: [0, 0, 0], text: "draw_number() digits" });
  for (const area of saveAreas) data.push({ label: area, bytes: [0, 0, 0, 0, 0], text: "saved scratch registers" });
  return { code: peephole(code), data, variables };
}

// Drop "JP x" when x is the next instruction, unless a skip guards that jump.
function peephole(code) {
  const out = [];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c.op !== undefined && c.op >>> 12 === 1 && c.ref) {
      let k = i + 1;
      const next = new Set();
      while (k < code.length && code[k].op === undefined) {
        if (code[k].label) next.add(code[k].label);
        k++;
      }
      const prev = out.findLast((p) => p.op !== undefined);
      if (next.has(c.ref) && !(prev && isSkip(prev.op))) continue;
    }
    out.push(c);
  }
  return out;
}
const isSkip = (op) =>
  [3, 4, 5, 9].includes(op >>> 12) || (op >>> 12 === 14 && [0x9e, 0xa1].includes(op & 255));

function fold(op, a, b) {
  switch (op) {
    case "+": return (a + b) & 255;
    case "-": return (a - b) & 255;
    case "*": return (a * b) & 255;
    case "/": return Math.floor(a / b);
    case "%": return a % b;
    case "&": return a & b;
    case "|": return a | b;
    case "^": return a ^ b;
    case "<<": return b >= 8 ? 0 : (a << b) & 255;
    case ">>": return b >= 8 ? 0 : a >> b;
    case "==": return Number(a === b);
    case "!=": return Number(a !== b);
    case "<": return Number(a < b);
    case "<=": return Number(a <= b);
    case ">": return Number(a > b);
    case ">=": return Number(a >= b);
  }
}
