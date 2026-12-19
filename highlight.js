// Syntax colouring for the editor. Unlike the compiler's lexer it never
// fails, so half-typed code is still coloured.
import { BUILTINS, KEYS } from "./compiler/codegen.js";

const CONTROL = new Set(["if", "else", "while", "do", "for", "break", "continue", "return"]);
const TYPES = new Set(["byte", "void", "const", "sprite"]);
const VALUES = new Set(["true", "false"]);
// Comments, numbers and characters, words, then any other single character.
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(0x[0-9a-f]*|0b[01]*|\d+|'(?:\\.|[^'\\\n])*'?)|([a-z_]\w*)|([^\s\w])/gi;

const escape = (s) =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const span = (kind, text) => '<span class="hl-' + kind + '">' + escape(text) + "</span>";

function word(text, rest) {
  if (CONTROL.has(text)) return "control";
  if (TYPES.has(text)) return "type";
  if (VALUES.has(text) || Object.hasOwn(KEYS, text)) return "constant";
  if (/^\s*\(/.test(rest)) return Object.hasOwn(BUILTINS, text) ? "builtin" : "function";
  return null;
}

export function highlight(source) {
  let html = "";
  let last = 0;
  for (const m of source.matchAll(TOKEN)) {
    html += escape(source.slice(last, m.index));
    const [text, comment, number, name] = m;
    const kind = comment
      ? "comment"
      : number
        ? "number"
        : name
          ? word(name, source.slice(m.index + text.length))
          : "punct";
    html += kind ? span(kind, text) : escape(text);
    last = m.index + text.length;
  }
  // A trailing newline needs a character after it, or the last line collapses.
  return html + escape(source.slice(last)) + "\n ";
}
