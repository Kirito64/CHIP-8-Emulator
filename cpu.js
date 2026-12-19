import { profiles } from "./profiles.js";
const FONT_SET = [
  0xf0,
  0x90,
  0x90,
  0x90,
  0xf0, //0
  0x20,
  0x60,
  0x20,
  0x20,
  0x70, //1
  0xf0,
  0x10,
  0xf0,
  0x80,
  0xf0, //2
  0xf0,
  0x10,
  0xf0,
  0x10,
  0xf0, //3
  0x90,
  0x90,
  0xf0,
  0x10,
  0x10, //4
  0xf0,
  0x80,
  0xf0,
  0x10,
  0xf0, //5
  0xf0,
  0x80,
  0xf0,
  0x90,
  0xf0, //6
  0xf0,
  0x10,
  0x20,
  0x40,
  0x40, //7
  0xf0,
  0x90,
  0xf0,
  0x90,
  0xf0, //8
  0xf0,
  0x90,
  0xf0,
  0x10,
  0xf0, //9
  0xf0,
  0x90,
  0xf0,
  0x90,
  0x90, //A
  0xe0,
  0x90,
  0xe0,
  0x90,
  0xe0, //B
  0xf0,
  0x80,
  0x80,
  0x80,
  0xf0, //C
  0xe0,
  0x90,
  0x90,
  0x90,
  0xe0, //D
  0xf0,
  0x80,
  0xf0,
  0x80,
  0xf0, //E
  0xf0,
  0x80,
  0xf0,
  0x80,
  0x80,
];

export class Chip8 {
  ram = new Uint8Array(4096);
  v = new Uint8Array(16);
  pixels = new Uint8Array(64 * 32);
  keys = new Uint8Array(16);
  stack = [];
  pc = 0x200;
  i = 0;
  delay = 0;
  sound = 0;
  waiting = null;
  held = null;
  drawn = false;

  constructor(rom, profile = "vip", overrides = {}) {
    if (!Object.hasOwn(profiles, profile)) throw Error("Unknown profile");
    this.quirks = { ...profiles[profile], ...overrides };
    if (rom.length < 2 || rom.length > 3584)
      throw Error("Choose a ROM of 2–3584 bytes");
    this.ram.set(FONT_SET, 0x50);
    this.ram.set(rom, this.pc);
  }

  key(k, down) {
    this.keys[k] = Number(down);
    if (this.waiting === null) return;
    if (down && this.held === null) this.held = k;
    if (!down && this.held === k) {
      this.v[this.waiting] = k;
      this.waiting = this.held = null;
    }
  }

  tick() {
    if (this.delay) this.delay--;
    if (this.sound) this.sound--;
    this.drawn = false;
  }

  memory(size) {
    if (this.i + size > 4096) throw Error("Memory access outside RAM");
    return this.ram.subarray(this.i, this.i + size);
  }

  draw(x, y, n) {
    const sprite = this.memory(n);
    this.v[15] = 0;
    x %= 64;
    y %= 32;
    for (let row = 0; row < n && (this.quirks.wrap || y + row < 32); row++) {
      for (let col = 0; col < 8 && (this.quirks.wrap || x + col < 64); col++) {
        if (!(sprite[row] & (128 >> col))) continue;
        const pos = ((row + y) % 32) * 64 + ((x + col) % 64);
        this.v[15] |= this.pixels[pos];
        this.pixels[pos] ^= 1;
      }
    }
    this.drawn = true;
  }

  get opcode() {
    if (this.pc > 4094) throw Error("Program counter outside RAM");
    return (this.ram[this.pc] << 8) | this.ram[this.pc + 1];
  }

  step() {
    if (this.waiting !== null) return false;
    const op = this.opcode;
    const group = op >>> 12,
      x = (op >> 8) & 15,
      y = (op >> 4) & 15;
    const n = op & 15,
      byte = op & 255,
      addr = op & 4095;
    if (group === 13 && this.quirks.waitDraw && this.drawn) return false;
    const v = this.v,
      a = v[x],
      b = v[y],
      shift = this.quirks.shiftX ? a : b;
    let next = this.pc + 2;
    const invalid = () => {
      throw Error("Unsupported opcode " + op.toString(16).padStart(4, "0"));
    };
    switch (group) {
      case 0:
        if (op === 0xe0) this.pixels.fill(0);
        else if (op === 0xee) {
          if (!this.stack.length) throw Error("Stack underflow");
          next = this.stack.pop();
        } else invalid();
        break;
      case 1:
        next = addr;
        break;
      case 2:
        if (this.stack.length === 16) throw Error("Stack overflow");
        this.stack.push(next);
        next = addr;
        break;
      case 3:
        if (a === byte) next += 2;
        break;
      case 4:
        if (a !== byte) next += 2;
        break;
      case 5:
      case 9:
        if (n) invalid();
        if ((a === b) === (group === 5)) next += 2;
        break;
      case 6:
        v[x] = byte;
        break;
      case 7:
        v[x] += byte;
        break;
      case 8:
        switch (n) {
          case 0:
            v[x] = b;
            break;
          case 1:
            v[x] = a | b;
            if (this.quirks.clearVF) v[15] = 0;
            break;
          case 2:
            v[x] = a & b;
            if (this.quirks.clearVF) v[15] = 0;
            break;
          case 3:
            v[x] = a ^ b;
            if (this.quirks.clearVF) v[15] = 0;
            break;
          case 4:
            v[x] = a + b;
            v[15] = Number(a + b > 255);
            break;
          case 5:
            v[x] = a - b;
            v[15] = Number(a >= b);
            break;
          case 6:
            v[x] = shift >> 1;
            v[15] = shift & 1;
            break;
          case 7:
            v[x] = b - a;
            v[15] = Number(b >= a);
            break;
          case 14:
            v[x] = shift << 1;
            v[15] = shift >> 7;
            break;
          default:
            invalid();
        }
        break;
      case 10:
        this.i = addr;
        break;
      case 11:
        next = addr + v[this.quirks.jumpX ? x : 0];
        break;
      case 12:
        v[x] = Math.floor(Math.random() * 256) & byte;
        break;
      case 13:
        if (!n) invalid();
        this.draw(a, b, n);
        break;
      case 14:
        if (byte !== 0x9e && byte !== 0xa1) invalid();
        if (Boolean(this.keys[a & 15]) === (byte === 0x9e)) next += 2;
        break;
      case 15:
        switch (byte) {
          case 7:
            v[x] = this.delay;
            break;
          case 10:
            this.waiting = x;
            this.held = this.keys.includes(1) ? this.keys.indexOf(1) : null;
            break;
          case 21:
            this.delay = a;
            break;
          case 24:
            this.sound = a;
            break;
          case 30:
            this.i = (this.i + a) & 4095;
            break;
          case 41:
            this.i = 0x50 + 5 * (a & 15);
            break;
          case 51:
            this.memory(3).set([
              Math.floor(a / 100),
              Math.floor(a / 10) % 10,
              a % 10,
            ]);
            break;
          case 0x55:
          case 0x65: {
            const block = this.memory(x + 1);
            if (byte === 0x55) block.set(v.subarray(0, x + 1));
            else v.set(block);
            if (this.quirks.increment === "x+1") this.i += x + 1;
            if (this.quirks.increment === "x") this.i += x;
            break;
          }
          default:
            invalid();
        }
    }
    this.pc = next;
    return true;
  }
}
