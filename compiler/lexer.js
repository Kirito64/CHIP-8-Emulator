// Stage 1: turn source text into tokens such as names, numbers and operators.
export class CompileError extends Error {
  constructor(message, at) {
    super(message);
    this.line = at?.line ?? 1;
    this.col = at?.col ?? 1;
  }
}

// Longest operators first, so "<<=" is never read as "<", "<", "=".
const OPERATORS = [
  "<<=", ">>=",
  "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=",
  "==", "!=", "<=", ">=", "&&", "||", "<<", ">>",
  "+", "-", "*", "/", "%", "&", "|", "^", "~", "!", "<", ">", "=",
  "(", ")", "{", "}", "[", "]", ";", ",",
];

export function tokenize(source) {
  const tokens = [];
  let i = 0,
    line = 1,
    col = 1;
  const advance = (n) => {
    for (let k = 0; k < n; k++) {
      if (source[i++] === "\n") {
        line++;
        col = 1;
      } else col++;
    }
  };
  while (i < source.length) {
    const c = source[i];
    const at = { line, col };
    if (/\s/.test(c)) {
      advance(1);
    } else if (source.startsWith("//", i)) {
      while (i < source.length && source[i] !== "\n") advance(1);
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) throw new CompileError("Comment is never closed with */", at);
      advance(end + 2 - i);
    } else if (/[0-9]/.test(c)) {
      const text = /^(0x[0-9a-f]+|0b[01]+|[0-9]+)[a-z0-9_]*/i.exec(
        source.slice(i),
      )[0];
      const value = /^0b[01]+$/i.test(text)
        ? parseInt(text.slice(2), 2)
        : /^0b/i.test(text)
          ? NaN
          : Number(text);
      if (!Number.isInteger(value))
        throw new CompileError("“" + text + "” is not a number", at);
      if (value > 255)
        throw new CompileError(
          text + " does not fit in a byte (0-255)",
          at,
        );
      tokens.push({ type: "number", value, ...at });
      advance(text.length);
    } else if (c === "'") {
      const match = /^'(\\?.)'/.exec(source.slice(i));
      if (!match) throw new CompileError("Character literal must be like 'A'", at);
      const ch = match[1].length === 2
        ? { n: "\n", t: "\t", 0: "\0", "\\": "\\", "'": "'" }[match[1][1]]
        : match[1];
      if (ch === undefined || ch.charCodeAt(0) > 255)
        throw new CompileError("Unsupported character " + match[0], at);
      tokens.push({ type: "number", value: ch.charCodeAt(0), ...at });
      advance(match[0].length);
    } else if (c === '"') {
      throw new CompileError("Strings are not supported: CHIP-8 has no text output", at);
    } else if (c === "#") {
      throw new CompileError("There is no preprocessor: built-in functions are always available, and constants use “const byte”", at);
    } else if (/[a-z_]/i.test(c)) {
      const text = /^[a-z_][a-z0-9_]*/i.exec(source.slice(i))[0];
      tokens.push({ type: "name", value: text, ...at });
      advance(text.length);
    } else {
      const op = OPERATORS.find((o) => source.startsWith(o, i));
      if (!op) throw new CompileError("Unexpected character “" + c + "”", at);
      tokens.push({ type: "op", value: op, ...at });
      advance(op.length);
    }
  }
  tokens.push({ type: "eof", value: "end of file", line, col });
  return tokens;
}
