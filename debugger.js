export const hex = (value, width = 2) =>
  value.toString(16).toUpperCase().padStart(width, "0");

export function disassemble(op, q) {
  const group = op >>> 12,
    n = op & 15,
    byte = op & 255;
  const x = "V" + hex((op >> 8) & 15, 1),
    y = "V" + hex((op >> 4) & 15, 1);
  const addr = "$" + hex(op & 4095, 3),
    imm = "$" + hex(byte);
  const invalid = "DATA $" + hex(op, 4);
  switch (group) {
    case 0:
      return op === 224 ? "CLS" : op === 238 ? "RET" : invalid;
    case 1:
      return "JP " + addr;
    case 2:
      return "CALL " + addr;
    case 3:
      return "SE " + x + ", " + imm;
    case 4:
      return "SNE " + x + ", " + imm;
    case 5:
    case 9:
      return n ? invalid : (group === 5 ? "SE " : "SNE ") + x + ", " + y;
    case 6:
      return "LD " + x + ", " + imm;
    case 7:
      return "ADD " + x + ", " + imm;
    case 8: {
      const name =
        ["LD", "OR", "AND", "XOR", "ADD", "SUB", "SHR", "SUBN"][n] ??
        (n === 14 ? "SHL" : null);
      return name
        ? name + " " + x + ", " + ((n === 6 || n === 14) && q.shiftX ? x : y)
        : invalid;
    }
    case 10:
      return "LD I, " + addr;
    case 11:
      return "JP " + (q.jumpX ? x : "V0") + ", " + addr;
    case 12:
      return "RND " + x + ", " + imm;
    case 13:
      return n ? "DRW " + x + ", " + y + ", " + n : invalid;
    case 14:
      return byte === 158 ? "SKP " + x : byte === 161 ? "SKNP " + x : invalid;
    case 15:
      return (
        {
          0x07: "LD " + x + ", DT",
          0x0a: "LD " + x + ", K",
          0x15: "LD DT, " + x,
          0x18: "LD ST, " + x,
          0x1e: "ADD I, " + x,
          0x29: "LD F, " + x,
          0x33: "LD B, " + x,
          0x55: "LD [I], " + x,
          0x65: "LD " + x + ", [I]",
        }[byte] ?? invalid
      );
  }
}

export class Debugger {
  history = [];
  target = null;
  stopped = null;
  skip = null;
  constructor(cpu, breakpoints = new Set()) {
    this.cpu = cpu;
    this.breakpoints = breakpoints;
  }
  resume(mode) {
    const { pc, stack } = this.cpu;
    this.skip = this.stopped === pc ? pc : null;
    this.stopped = null;
    this.target =
      mode === "over" ? stack.length : mode === "out" ? stack.length - 1 : null;
  }
  step() {
    const { pc, opcode } = this.cpu;
    if (!this.cpu.step()) return false;
    this.history.unshift({ pc, opcode });
    if (this.history.length > 32) this.history.pop();
    this.skip = this.stopped = null;
    return true;
  }
  frame(count) {
    const c = this.cpu;
    for (let i = 0; i < count; i++) {
      if (c.waiting !== null) break;
      if (this.breakpoints.has(c.pc) && this.skip !== c.pc) {
        this.stopped = c.pc;
        return "Breakpoint at $" + hex(c.pc, 3);
      }
      if (!this.step()) break;
      if (this.target !== null && c.stack.length <= this.target)
        return "Step complete";
    }
    return "";
  }
}
