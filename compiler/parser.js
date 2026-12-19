// Stage 2: turn tokens into a syntax tree by recursive descent.
import { CompileError } from "./lexer.js";

// Binary operators from loosest to tightest. Each level's operands are
// parsed at the next level, which is what makes * bind tighter than +.
const LEVELS = [
  ["||"],
  ["&&"],
  ["|"],
  ["^"],
  ["&"],
  ["==", "!="],
  ["<", "<=", ">", ">="],
  ["<<", ">>"],
  ["+", "-"],
  ["*", "/", "%"],
];
const ASSIGN = ["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>="];
const C_TYPES = ["int", "char", "short", "long", "unsigned", "signed", "float", "double", "bool", "uint8_t", "int8_t"];

export function parse(tokens) {
  let pos = 0;
  const peek = (offset = 0) => tokens[pos + offset];
  const is = (value, offset = 0) => {
    const t = peek(offset);
    return (t.type === "op" || t.type === "name") && t.value === value;
  };
  const next = () => tokens[pos++];
  const fail = (message, token = peek()) => {
    throw new CompileError(message, token);
  };
  const describe = (t) =>
    t.type === "eof" ? "the end of the file" : "“" + t.value + "”";
  const expect = (value, hint) => {
    if (is(value)) return next();
    fail("Expected “" + value + "”" + (hint ? " " + hint : "") + " but found " + describe(peek()));
  };
  const name = (what) => {
    const t = peek();
    if (t.type !== "name") fail("Expected " + what + " but found " + describe(t));
    if (KEYWORDS.has(t.value)) fail("“" + t.value + "” is a keyword and cannot be used as " + what);
    return next();
  };
  const rejectCType = () => {
    if (C_TYPES.includes(peek().value) && peek().type === "name")
      fail("CHIP-8 registers are 8 bits wide, so every value is a byte: write “byte” instead of “" + peek().value + "”");
  };

  function program() {
    const globals = [];
    const functions = [];
    while (peek().type !== "eof") {
      rejectCType();
      const start = peek();
      if (is("sprite")) {
        next();
        const id = name("a sprite name");
        expect("=");
        const values = list();
        expect(";");
        globals.push({ kind: "array", sprite: true, name: id.value, size: null, init: values, at: id });
      } else if (is("const")) {
        next();
        rejectCType();
        expect("byte", "after const");
        do {
          const id = name("a constant name");
          expect("=", "because constants need a value");
          globals.push({ kind: "var", constant: true, name: id.value, init: expression(), at: id });
        } while (is(",") && next());
        expect(";");
      } else if (is("void") || is("byte")) {
        const returns = next().value;
        const id = name(returns === "void" ? "a function name" : "a variable or function name");
        if (is("(")) {
          functions.push(fn(returns, id));
          continue;
        }
        if (returns === "void") fail("Variables are bytes: write “byte " + id.value + "”", start);
        let first = id;
        for (;;) {
          globals.push(declarator(first, true));
          if (!is(",")) break;
          next();
          first = name("a variable name");
        }
        expect(";");
      } else {
        fail("Expected a declaration such as “byte x;”, “sprite s = {…};” or “void main() {…}” but found " + describe(start));
      }
    }
    return { globals, functions };
  }

  function declarator(id, global) {
    if (is("[")) {
      if (!global) fail("Arrays must be declared outside functions, at the top of the program");
      next();
      const size = is("]") ? null : expression();
      expect("]");
      let init = null;
      if (is("=")) {
        next();
        init = list();
      }
      if (!size && !init) fail("Give the array a size, like “" + id.value + "[8]”, or a list of values", id);
      return { kind: "array", sprite: false, name: id.value, size, init, at: id };
    }
    let init = null;
    if (is("=")) {
      next();
      if (is("{")) fail("Only arrays take a { … } list");
      init = expression();
    }
    return { kind: global ? "var" : "local", constant: false, name: id.value, init, at: id };
  }

  function list() {
    expect("{", "to start the list of values");
    const values = [];
    while (!is("}")) {
      values.push(expression());
      if (!is(",")) break;
      next();
    }
    expect("}", "to end the list of values");
    return values;
  }

  function fn(returns, id) {
    expect("(");
    const params = [];
    if (is("void") && is(")", 1)) next();
    while (!is(")")) {
      rejectCType();
      expect("byte", "before the parameter name");
      params.push(name("a parameter name"));
      if (!is(",")) break;
      next();
    }
    expect(")");
    if (!is("{")) fail("Expected “{” to start the body of " + id.value + "()");
    return { kind: "function", name: id.value, returns, params, body: block(), at: id };
  }

  function block() {
    const at = expect("{");
    const body = [];
    while (!is("}")) {
      if (peek().type === "eof") fail("Missing “}” to close the block opened on line " + at.line);
      body.push(statement());
    }
    next();
    return { kind: "block", body, at };
  }

  function statement() {
    const t = peek();
    rejectCType();
    if (is("{")) return block();
    if (is(";")) {
      next();
      return { kind: "empty", at: t };
    }
    if (is("byte") || is("const")) {
      const constant = is("const") && Boolean(next());
      if (constant) {
        rejectCType();
        expect("byte", "after const");
      } else next();
      const list = [];
      do {
        const id = name("a variable name");
        if (constant) {
          expect("=", "because constants need a value");
          list.push({ kind: "local", constant: true, name: id.value, init: expression(), at: id });
        } else list.push(declarator(id, false));
      } while (is(",") && next());
      expect(";");
      return { kind: "group", body: list, at: t };
    }
    if (is("sprite") || is("void")) fail("“" + t.value + "” declarations must be outside functions");
    if (is("if")) {
      next();
      expect("(");
      const cond = expression();
      expect(")");
      const then = statement();
      let otherwise = null;
      if (is("else")) {
        next();
        otherwise = statement();
      }
      return { kind: "if", cond, then, otherwise, at: t };
    }
    if (is("while")) {
      next();
      expect("(");
      const cond = expression();
      expect(")");
      return { kind: "while", cond, body: statement(), at: t };
    }
    if (is("do")) {
      next();
      const body = statement();
      expect("while", "after the do body");
      expect("(");
      const cond = expression();
      expect(")");
      expect(";");
      return { kind: "do", cond, body, at: t };
    }
    if (is("for")) {
      next();
      expect("(");
      let init = null;
      if (is("byte")) init = statement();
      else {
        if (!is(";")) init = { kind: "expr", expr: expression(), at: peek() };
        expect(";");
      }
      const cond = is(";") ? null : expression();
      expect(";");
      const step = is(")") ? null : expression();
      expect(")");
      return { kind: "for", init, cond, step, body: statement(), at: t };
    }
    if (is("break") || is("continue")) {
      next();
      expect(";");
      return { kind: t.value, at: t };
    }
    if (is("return")) {
      next();
      const value = is(";") ? null : expression();
      expect(";");
      return { kind: "return", value, at: t };
    }
    if (is("else")) fail("“else” without a matching “if”");
    const expr = expression();
    expect(";", "after the statement");
    return { kind: "expr", expr, at: t };
  }

  function expression() {
    const left = binary(0);
    if (peek().type === "op" && ASSIGN.includes(peek().value)) {
      const op = next();
      if (left.kind !== "name" && left.kind !== "index")
        fail("Only a variable or array element can be assigned to", op);
      return { kind: "assign", op: op.value, target: left, value: expression(), at: op };
    }
    return left;
  }

  function binary(level) {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    while (peek().type === "op" && LEVELS[level].includes(peek().value)) {
      const op = next();
      const right = binary(level + 1);
      left = { kind: level < 2 ? "logical" : "binary", op: op.value, left, right, at: op };
    }
    return left;
  }

  function unary() {
    const t = peek();
    if (is("!") || is("~") || is("-") || is("+")) {
      next();
      const arg = unary();
      return t.value === "+" ? arg : { kind: "unary", op: t.value, arg, at: t };
    }
    if (is("++") || is("--")) {
      next();
      const target = unary();
      if (target.kind !== "name" && target.kind !== "index") fail(t.value + " needs a variable", t);
      return { kind: "prefix", op: t.value, target, at: t };
    }
    let node = primary();
    while (is("++") || is("--")) {
      const op = next();
      if (node.kind !== "name" && node.kind !== "index") fail(op.value + " needs a variable", op);
      node = { kind: "postfix", op: op.value, target: node, at: op };
    }
    return node;
  }

  function primary() {
    const t = peek();
    if (t.type === "number") {
      next();
      return { kind: "number", value: t.value, at: t };
    }
    if (is("(")) {
      next();
      const inner = expression();
      expect(")");
      return inner;
    }
    if (is("true") || is("false")) {
      next();
      return { kind: "number", value: t.value === "true" ? 1 : 0, at: t };
    }
    if (t.type === "name" && !KEYWORDS.has(t.value)) {
      next();
      if (is("(")) {
        next();
        const args = [];
        while (!is(")")) {
          args.push(expression());
          if (!is(",")) break;
          next();
        }
        expect(")", "to close the call to " + t.value + "()");
        return { kind: "call", name: t.value, args, at: t };
      }
      if (is("[")) {
        next();
        const index = expression();
        expect("]");
        return { kind: "index", name: t.value, index, at: t };
      }
      return { kind: "name", name: t.value, at: t };
    }
    fail("Expected a value but found " + describe(t));
  }

  return program();
}

const KEYWORDS = new Set([
  "byte", "void", "const", "sprite", "if", "else", "while", "do", "for",
  "break", "continue", "return", "true", "false",
]);
