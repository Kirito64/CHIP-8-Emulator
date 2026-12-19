// The code panel: edit Chip C, compile it in the browser and follow it while debugging.
import { compile } from "./compiler/index.js";
import { examples } from "./compiler/examples.js";
import { highlight } from "./highlight.js";

const $ = (id) => document.getElementById(id);
const LINE = 20; // px, must match .editor line-height
const PAD = 10; // px, must match the textarea's top padding
const STORE = "chip-c-source";
const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, "0");
const escape = (s) =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

export function setupEditor({ run, toggleBreakpoint, breakpoints }) {
  const source = $("source");
  const gutter = document.querySelector(".gutter > div");
  const errorBar = document.querySelector(".bar.error");
  const hereBar = document.querySelector(".bar.here");
  const colours = $("highlight");
  let program = null; // last successful compile
  let stale = false;
  let rows = new Map(); // address → assembly row
  let firstAddress = new Map(); // source line → first instruction
  let errorLine = null,
    hereLine = null,
    lineCount = 0;
  let shown = { pc: -1, paused: false, attached: false };

  // ---- Opening the panel ----
  function open(on) {
    document.querySelector("main").classList.toggle("coding", on);
    $("code").hidden = !on;
    $("coding").setAttribute("aria-pressed", String(on));
    localStorage.setItem(STORE + "-open", on ? "1" : "");
    if (on) layout();
  }
  $("coding").onclick = () => open($("code").hidden);

  for (const e of examples) $("example").add(new Option(e.title, e.id));
  $("example").onchange = () => {
    const example = examples.find((e) => e.id === $("example").value);
    $("example").value = "";
    if (!example) return;
    if (source.value.trim() && source.value !== example.source && !confirm("Replace your code with the “" + example.title + "” example?")) return;
    source.value = example.source;
    edited();
    build();
  };
  source.value = localStorage.getItem(STORE) ?? examples[0].source;

  // ---- Typing ----
  function insert(text) {
    source.focus();
    if (!document.execCommand("insertText", false, text))
      source.setRangeText(text, source.selectionStart, source.selectionEnd, "end");
  }
  source.onkeydown = (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      build();
    } else if (e.key === "Tab" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      insert("  ");
    } else if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      // Keep the current line's indentation, one level deeper after "{".
      const before = source.value.slice(0, source.selectionStart);
      const current = before.slice(before.lastIndexOf("\n") + 1);
      const indent = /^\s*/.exec(current)[0] + (/\{\s*$/.test(current) ? "  " : "");
      e.preventDefault();
      insert("\n" + indent);
    }
  };
  source.oninput = edited;
  source.onscroll = layout;
  function edited() {
    localStorage.setItem(STORE, source.value);
    paint();
    if (program && !stale) {
      stale = true;
      $("result").className = "";
      $("result").textContent = "Edited since the last compile. Press ⌘/Ctrl + Enter to run the new code.";
    }
    errorLine = null;
    layout();
  }

  // ---- Compiling ----
  $("compile").onclick = build;
  function build() {
    const out = compile(source.value);
    if (out.error) {
      const { line, col, message } = out.error;
      errorLine = line;
      $("result").className = "fail";
      $("result").innerHTML = '<button id="jump">Line ' + line + ":" + col + "</button> " + escape(message);
      $("jump").onclick = () => reveal(line, col);
      layout();
      return;
    }
    program = out;
    stale = false;
    errorLine = null;
    firstAddress = new Map();
    for (const [address, line] of [...out.lines].sort((a, b) => a[0] - b[0]))
      if (!firstAddress.has(line)) firstAddress.set(line, address);
    $("result").className = "ok";
    $("result").textContent =
      "Compiled to " + (out.codeSize + out.dataSize) + " bytes: " +
      out.codeSize / 2 + " instructions and " + out.dataSize + " bytes of data. " +
      "Click the screen and play.";
    showAssembly(out);
    showVariables(out);
    run(out.bytes);
    source.blur(); // let the keys reach the keypad
  }
  function reveal(line, col = 1) {
    const lines = source.value.split("\n");
    const at = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + col - 1;
    source.focus();
    source.setSelectionRange(at, at);
    source.scrollTop = Math.max(0, (line - 4) * LINE);
  }

  function showAssembly(out) {
    $("asm").innerHTML = out.listing
      .map((l) =>
        l.kind === "code"
          ? '<div class="row-code" data-pc="' + l.address + '" data-line="' + l.line + '"><i></i>' +
            hex(l.address, 3) + "  " + l.word + "  " + escape(l.text.padEnd(18)) +
            "<small>" + l.line + "</small></div>"
          : l.kind === "data"
            ? '<div class="row-data">  ' + hex(l.address, 3) + "  " + escape(l.word.padEnd(24)) + " " + escape(l.text) + "</div>"
            : '<div class="row-' + l.kind + '">' + escape(l.text) + "</div>",
      )
      .join("");
    rows = new Map([...$("asm").querySelectorAll("[data-pc]")].map((r) => [Number(r.dataset.pc), r]));
  }
  $("asm").onclick = (e) => {
    const row = e.target.closest("[data-pc]");
    if (row) {
      toggleBreakpoint(Number(row.dataset.pc));
      marks();
    }
  };
  $("asm").onmouseover = (e) => {
    const row = e.target.closest("[data-line]");
    if (row && !stale) hover(Number(row.dataset.line));
  };
  $("asm").onmouseleave = () => hover(null);
  let hovered = null;
  function hover(line) {
    hovered = line;
    layout();
  }

  function showVariables(out) {
    $("vars").innerHTML = out.variables.length
      ? out.variables
          .map((v) => "<div><span>" + escape(v.where) + "</span>" + escape((v.scope === "global" ? "" : v.scope + "() ") + v.name) + "</div>")
          .join("")
      : "<small>No variables</small>";
  }

  // ---- Line numbers, breakpoints and the highlighted lines ----
  gutter.parentElement.onclick = (e) => {
    const n = Number(e.target.dataset?.n);
    if (!n) return;
    if (!program || stale) {
      $("result").className = "";
      $("result").textContent = "Compile first, then click a line number to stop there.";
      return;
    }
    const address = firstAddress.get(n);
    if (address === undefined) {
      $("result").className = "";
      $("result").textContent = "Line " + n + " has no instructions to stop at.";
      return;
    }
    toggleBreakpoint(address);
    marks();
  };
  function marks() {
    const points = breakpoints();
    const usable = program && !stale && shown.attached;
    for (const [address, row] of rows) row.classList.toggle("bp", Boolean(usable && points.has(address)));
    for (const div of gutter.children) {
      const address = usable ? firstAddress.get(Number(div.dataset.n)) : undefined;
      div.classList.toggle("bp", address !== undefined && points.has(address));
    }
  }
  function bar(element, line) {
    element.hidden = !line;
    if (line) element.style.transform = "translateY(" + (PAD + (line - 1) * LINE - source.scrollTop) + "px)";
  }
  // The coloured copy sits under the transparent textarea and follows its scroll.
  function paint() {
    colours.innerHTML = highlight(source.value);
  }
  function layout() {
    colours.scrollTop = source.scrollTop;
    colours.scrollLeft = source.scrollLeft;
    const count = source.value.split("\n").length;
    if (count !== lineCount) {
      lineCount = count;
      gutter.innerHTML = Array.from({ length: count }, (_, i) => '<div data-n="' + (i + 1) + '">' + (i + 1) + "</div>").join("");
      marks();
    }
    gutter.style.transform = "translateY(" + -source.scrollTop + "px)";
    for (const div of gutter.children) {
      const n = Number(div.dataset.n);
      div.classList.toggle("error", n === errorLine);
      div.classList.toggle("here", n === hereLine);
    }
    bar(errorBar, errorLine);
    bar(hereBar, hovered ?? hereLine);
  }

  // Called after every emulator frame. Only paused code is highlighted.
  function update({ pc, running, attached }) {
    const paused = attached && !running && program && !stale;
    if (shown.pc === pc && shown.paused === paused && shown.attached === attached) return;
    const wasAttached = shown.attached;
    shown = { pc, paused, attached };
    for (const row of $("asm").querySelectorAll(".current")) row.classList.remove("current");
    hereLine = null;
    if (paused) {
      const row = rows.get(pc);
      row?.classList.add("current");
      // Scroll only the listing: scrollIntoView would also move the page.
      if (row && !$("asm-panel").hidden) {
        const box = $("asm").getBoundingClientRect(), r = row.getBoundingClientRect();
        if (r.top < box.top || r.bottom > box.bottom)
          $("asm").scrollTop += r.top - box.top - box.height / 2;
      }
      hereLine = program.lines.get(pc) ?? null;
      if (hereLine && !$("code").hidden) {
        const top = (hereLine - 1) * LINE;
        if (top < source.scrollTop || top > source.scrollTop + source.clientHeight - 3 * LINE)
          source.scrollTop = Math.max(0, top - 4 * LINE);
      }
    }
    if (wasAttached !== attached) marks();
    layout();
  }

  open(localStorage.getItem(STORE + "-open") === "1");
  paint();
  layout();
  return { update, refresh: marks };
}
