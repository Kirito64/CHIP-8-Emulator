// The whole pipeline: text → tokens → syntax tree → instructions → bytes.
import { tokenize, CompileError } from "./lexer.js";
import { parse } from "./parser.js";
import { generate } from "./codegen.js";
import { assemble, formatListing } from "./assembler.js";

export { formatListing };

export function compile(source) {
  try {
    return assemble(generate(parse(tokenize(source))));
  } catch (e) {
    if (e instanceof CompileError)
      return { error: { message: e.message, line: e.line, col: e.col } };
    throw e;
  }
}
