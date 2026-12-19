import { gameFor } from "./library.js";
import { setupLibrary } from "./browser-library.js";
import { Clock } from "./clock.js";
import { Chip8 } from "./cpu.js";
import { Debugger, hex, disassemble } from "./debugger.js";
import { profiles, bundledProfile } from "./profiles.js";
import { codes, keys, keyIndex, chipKey } from "./keypad.js";
import { setupEditor } from "./editor.js";
const $ = (id) => document.getElementById(id);
let debug, previous, editor;
function snapshot() {
  previous = { ram: cpu.ram.slice(), v: cpu.v.slice() };
}
function line(pc, opcode) {
  return (
    hex(pc, 3) + "  " + hex(opcode, 4) + "  " + disassemble(opcode, cpu.quirks)
  );
}
function inspect() {
  $("out").disabled = !cpu.stack.length;
  if (!$("debug").open) return;
  const points = debug.breakpoints;
  $("points").textContent =
    "Breakpoints · " + ([...points].map((p) => hex(p, 3)).join(" ") || "none");
  const lines = [];
  for (
    let pc = Math.max(cpu.pc & 1, cpu.pc - 6);
    pc <= Math.min(4094, cpu.pc + 8);
    pc += 2
  ) {
    const op = (cpu.ram[pc] << 8) | cpu.ram[pc + 1];
    lines.push(
      '<button data-pc="' +
        pc +
        '" class="' +
        (pc === cpu.pc ? "current" : "") +
        '">' +
        (points.has(pc) ? "● " : "· ") +
        line(pc, op) +
        "</button>",
    );
  }
  $("listing").innerHTML = lines.join("");
  $("stack").textContent =
    "Returns (top first) · " +
    (cpu.stack
      .slice()
      .reverse()
      .map((p) => hex(p, 3))
      .join(" ") || "empty");
  $("history").textContent =
    "Latest first\n" +
    debug.history.map((h) => line(h.pc, h.opcode)).join("\n");
}
$("debug").ontoggle = () => {
  if (cpu) inspect();
};
function toggle(pc) {
  if (!debug) return;
  if (!Number.isInteger(pc) || pc < 0 || pc > 4094) {
    $("message").textContent = "Use a hex address from 000 to FFE";
    return;
  }
  const points = debug.breakpoints;
  if (!points.delete(pc)) points.add(pc);
  $("message").textContent = "";
  inspect();
  editor?.refresh();
}
// Capture the visible address before the next frame replaces the listing.
$("listing").onpointerdown = (e) => {
  if (e.button === 0 && e.target.dataset.pc)
    toggle(Number(e.target.dataset.pc));
};
$("listing").onclick = (e) => {
  if (e.detail !== 0) return;
  if (e.target.dataset.pc) toggle(Number(e.target.dataset.pc));
};
$("toggle").onclick = () => {
  const value = $("bp").value;
  toggle(
    !value ? cpu?.pc : /^[0-9a-f]+$/i.test(value) ? parseInt(value, 16) : NaN,
  );
};
$("over").onclick = () => {
  if (cpu?.pc <= 4094 && cpu.opcode >>> 12 === 2) run(true, "over");
  else $("step").click();
};
$("out").onclick = () => {
  if (cpu?.stack.length) run(true, "out");
};
const ctx = document.querySelector("canvas").getContext("2d");
const frame = ctx.createImageData(64, 32);
let cpu,
  bytes,
  running = false,
  page = 512,
  follow = true,
  request = 0;
let audio,
  gain,
  enabled = true,
  last = 0,
  clock = new Clock();

let testing = false,
  audible = false;
function sound() {
  if (gain) {
    const on = testing || Boolean(enabled && running && cpu?.sound);
    if (on === audible) return;
    audible = on;
    if (on && audio.state !== "running") audio.resume().catch(() => {});
    gain.gain.setTargetAtTime(on ? 0.15 : 0, audio.currentTime, 0.003);
  }
}
async function unlock() {
  try {
    if (!audio) {
      audio = new AudioContext();
      gain = audio.createGain();
      gain.gain.value = 0;
      const osc = audio.createOscillator();
      osc.type = "square";
      osc.connect(gain).connect(audio.destination);
      osc.start();
    }
    await audio.resume();
    return true;
  } catch (e) {
    $("message").textContent = "Audio unavailable · " + e.message;
    return false;
  }
}
$("tone").onclick = async () => {
  if (testing || !(await unlock())) return;
  testing = true;
  sound();
  setTimeout(() => {
    testing = false;
    sound();
  }, 400);
};
$("audio").onclick = async () => {
  if (!(await unlock())) return;
  enabled = !enabled;
  $("audio").textContent = enabled ? "Mute" : "Unmute";
  $("audio").setAttribute("aria-pressed", String(!enabled));
  sound();
};
// Browsers only start audio after a user gesture, so unlock on the first one.
for (const type of ["pointerdown", "keydown"])
  window.addEventListener(type, () => unlock().then(sound), { once: true });
function showMemory() {
  if (follow) page = Math.min(4032, cpu.pc & ~63);
  $("follow").classList.toggle("on", follow);
  if (document.activeElement !== $("address"))
    $("address").value = hex(page, 3);
  let rows = [];
  for (let i = page; i < page + 64; i += 8) {
    rows.push(
      hex(i, 3) +
        "   " +
        Array.from(cpu.ram.slice(i, i + 8), (b, k) =>
          [cpu.pc, cpu.pc + 1].includes(i + k)
            ? "<mark>" + hex(b) + "</mark>"
            : previous.ram[i + k] !== b
              ? "<b>" + hex(b) + "</b>"
              : hex(b),
        ).join(" "),
    );
  }
  $("memory").innerHTML = rows.join("\n");
}
function seek(address) {
  if (!cpu) return;
  follow = false;
  page = Math.max(0, Math.min(4032, address));
  $("address").value = hex(page, 3);
  showMemory();
}
$("prev").onclick = () => seek(page - 64);
$("next").onclick = () => seek(page + 64);
$("address").onchange = (e) =>
  seek(
    /^[a-f0-9]{1,3}$/i.test(e.target.value)
      ? parseInt(e.target.value, 16)
      : page,
  );
$("follow").onclick = () => {
  follow = !follow;
  if (cpu) showMemory();
};
function fields(id, values) {
  $(id).innerHTML = Object.entries(values)
    .map(([k, v]) => "<div><small>" + k + "</small>" + v + "</div>")
    .join("");
}
function color(id) {
  return [
    ...$(id)
      .value.slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16)),
    255,
  ];
}
$("ink").oninput = $("paper").oninput = render;
$("full").onclick = async () => {
  try {
    await $("screen").requestFullscreen();
  } catch {
    $("message").textContent = "Fullscreen unavailable in this browser";
  }
};
window.ondragover = (e) => {
  e.preventDefault();
  $("screen").classList.add("drop");
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) $("screen").classList.remove("drop");
};
window.ondrop = (e) => {
  e.preventDefault();
  $("screen").classList.remove("drop");
  const files = e.dataTransfer.files;
  if (files.length === 1) load(files[0]);
  else $("message").textContent = "Drop one CHIP-8 ROM at a time";
};
function render() {
  if (!cpu) return;
  const ink = color("ink"),
    paper = color("paper");
  cpu.pixels.forEach((p, i) => frame.data.set(p ? ink : paper, 4 * i));
  ctx.putImageData(frame, 0, 0);
  $("play").textContent = running ? "Pause" : "Run";
  $("status").textContent = !running
    ? "Paused"
    : cpu.waiting !== null
      ? "Waiting for key"
      : "Running";
  fields("state", {
    PC: hex(cpu.pc, 3),
    I: hex(cpu.i, 3),
    OP: cpu.pc <= 4094 ? hex(cpu.opcode, 4) : "—",
    DT: hex(cpu.delay),
    ST: hex(cpu.sound),
    SP: hex(cpu.stack.length),
  });
  fields(
    "regs",
    Object.fromEntries(
      Array.from(cpu.v, (v, i) => [
        "V" + hex(i, 1),
        previous.v[i] !== v ? "<b>" + hex(v) + "</b>" : hex(v),
      ]),
    ),
  );
  showMemory();
  inspect();
  editor?.update({
    pc: cpu.pc,
    running,
    attached: $("rom").value === "compiled",
  });
  sound();
}
function run(value, mode) {
  if (value) debug.resume(mode);
  running = value;
  last = performance.now();
  clock = new Clock();
  $("message").textContent = "";
  render();
}
let preset = "vip",
  overrides = {};
function create(data, name) {
  const selected = $("profile").value;
  preset = selected === "auto" ? bundledProfile(name) : selected;
  const defaults = selected === "auto" ? gameFor(name)?.quirks : undefined;
  const fresh = new Chip8(data, preset, { ...defaults, ...overrides });
  $("mode").textContent =
    { vip: "COSMAC VIP", chip48: "CHIP-48", octo: "Octo CHIP-8" }[preset] +
    (Object.keys(overrides).length ? " *" : "");
  for (const input of $("quirks").querySelectorAll("input,select")) {
    if (input.type === "checkbox") input.checked = fresh.quirks[input.name];
    else input.value = fresh.quirks[input.name];
  }
  return fresh;
}
for (const [name, label] of Object.entries({
  shiftX: "Shift VX",
  clearVF: "Clear VF on logic",
  jumpX: "Jump with VX",
  waitDraw: "Wait for display",
  wrap: "Wrap sprites",
  increment: "Advance I",
})) {
  const row = document.createElement("label");
  row.innerHTML =
    label +
    (name === "increment"
      ? "<select><option>x+1</option><option>x</option><option>0</option></select>"
      : '<input type="checkbox">');
  const input = row.lastElementChild;
  input.name = name;
  input.onchange = () => {
    const value = input.type === "checkbox" ? input.checked : input.value;
    const defaults =
      $("profile").value === "auto"
        ? gameFor($("rom").value)?.quirks
        : undefined;
    if (value === (defaults?.[name] ?? profiles[preset][name]))
      delete overrides[name];
    else overrides[name] = value;
    reset();
  };
  $("quirks").append(row);
}
$("profile").onchange = () => {
  overrides = {};
  reset();
};
function reset() {
  if (!bytes) return;
  release();
  cpu = create(bytes, $("rom").value);
  debug = new Debugger(cpu, debug?.breakpoints);
  snapshot();
  run(true);
}
// Compiled programs run with the Octo profile at 50 instructions per frame.
const managed = (name) => gameFor(name) || name === "compiled";
async function load(file, compiled = false) {
  const ticket = ++request;
  try {
    if (file?.size > 3584) throw Error("Choose a ROM of 2–3584 bytes");
    const name = file ? (compiled ? "compiled" : "local") : $("rom").value;
    const game = gameFor(name);
    const source = file || (await fetch(game?.url ?? "/" + name));
    if (!file && !source.ok) throw Error("Could not load ROM");
    const data = new Uint8Array(await source.arrayBuffer());
    if (ticket !== request) return;
    if (data.length < 2)
      throw Error("ROM must contain at least one two-byte instruction");
    overrides = {};
    if (managed(name) || managed($("rom").dataset.current)) {
      const ticks = game?.ticks ?? (compiled ? 50 : 12);
      $("profile").value = "auto";
      $("rate").max = Math.max(3600, ticks * 60);
      $("rate").value = ticks * 60;
      $("rate").oninput();
    }
    $("instructions").hidden = !game;
    $("instructions").textContent = game?.controls ?? "";
    const fresh = create(data, name);
    release();
    cpu = fresh;
    debug = new Debugger(cpu);
    snapshot();
    bytes = data;
    $("local")?.remove();
    if (file) {
      const option = new Option(
        compiled ? "Your program" : file.name,
        name,
        true,
        true,
      );
      option.id = "local";
      $("rom").add(option);
    }
    $("rom").dataset.current = $("rom").value;
    run(true);
  } catch (e) {
    if (ticket !== request) return;
    $("rom").value = $("rom").dataset.current || "fishie.ch8";
    $("message").textContent = e.message;
  }
}
$("rom").onchange = () => load();
$("open").onclick = () => $("file").click();
$("file").onchange = (e) => {
  const f = e.target.files[0];
  if (f) load(f);
  e.target.value = "";
};
$("reset").onclick = reset;
$("play").onclick = () => {
  if (cpu) run(!running);
};
$("rate").oninput = () => ($("speed").textContent = $("rate").value + " Hz");
$("rate").oninput();
function execute(single) {
  try {
    if (
      !single ||
      (cpu.quirks.waitDraw && cpu.drawn && cpu.opcode >>> 12 === 13)
    )
      cpu.tick();
    const count = single ? 1 : Number($("rate").value) / 60;
    if (single) debug.step();
    else {
      const stop = debug.frame(count);
      if (stop) {
        running = false;
        $("message").textContent = stop;
      }
    }
  } catch (e) {
    running = false;
    $("message").textContent =
      e.message +
      " at 0x" +
      hex(cpu.pc, 3) +
      (e.message.includes("Unsupported")
        ? " · Check ROM and profile. Extended opcodes are unsupported."
        : "");
  }
}
$("step").onclick = () => {
  if (!cpu) return;
  run(false);
  snapshot();
  execute(true);
  render();
};
function loop(now) {
  if (running) {
    const ticks = clock.advance(now - last);
    last = now;
    if (ticks) {
      snapshot();
      for (let i = 0; i < ticks && running; i++) execute(false);
      render();
    }
  }
  requestAnimationFrame(loop);
}
const pressed = new Map();
function key(source, index) {
  if (!cpu) return;
  const old = pressed.get(source);
  if (index >= 0) pressed.set(source, index);
  else pressed.delete(source);
  const i = index >= 0 ? index : old;
  if (i === undefined) return;
  const down = Array.from(pressed.values()).includes(i);
  cpu.key(chipKey(i), down);
  $("pad").children[i].classList.toggle("active", down);
  if (!running) render();
}
function release() {
  for (const source of pressed.keys()) key(source, -1);
}
Array.from(codes, (code, i) => {
  const b = document.createElement("button");
  b.innerHTML = code + "<small>" + keys[i].toUpperCase() + "</small>";
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId);
    key(e.pointerId, i);
  };
  b.onlostpointercapture = (e) => key(e.pointerId, -1);
  $("pad").append(b);
});
window.onkeydown = (e) => {
  if (
    $("library").open ||
    e.target.matches("input:not([type=range]), textarea") ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.repeat
  )
    return;
  const shortcut = { p: "play", n: "step", o: "over", u: "out", b: "toggle" }[
    e.key.toLowerCase()
  ];
  if (shortcut) {
    e.preventDefault();
    if (shortcut === "toggle") toggle(cpu?.pc);
    else $(shortcut).click();
    return;
  }
  const index = keyIndex(e.key);
  if (index >= 0) {
    e.preventDefault();
    key(e.code, index);
  }
};
window.onkeyup = (e) => key(e.code, -1);
window.onblur = release;
document.onvisibilitychange = () => {
  if (document.hidden && running) run(false);
};
setupLibrary(
  $("rom"),
  () => load(),
  () => {
    const resume = running;
    if (resume) {
      running = false;
      sound();
      render();
    }
    release();
    return () => {
      if (resume) run(true);
    };
  },
);
editor = setupEditor({
  run: (bytes) => load(new File([bytes], "program.ch8"), true),
  toggleBreakpoint: (pc) => toggle(pc),
  breakpoints: () => debug?.breakpoints ?? new Set(),
});
load();
requestAnimationFrame(loop);
