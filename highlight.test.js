import { test, expect } from "bun:test";
import { highlight } from "./highlight.js";
import { examples } from "./compiler/examples.js";

const text = (html) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

// The coloured layer must hold exactly the typed characters, or it drifts
// out of line with the textarea above it.
test("colouring keeps every character, even in broken code", () => {
  const samples = [
    ...examples.map((e) => e.source),
    "x = 0b12 /* never closed\n  y <<= 'a",
    "int main( { \"str\" # @ $ 0x 'q",
    "a<b&&c>d // <tag> & more\n",
    "",
  ];
  for (const source of samples) expect(text(highlight(source))).toBe(source + "\n ");
});

test("tokens get the right colour class", () => {
  const html = highlight("sprite s = {0x80}; // hi\nvoid main() { if (key(KEY_W)) draw(s, 1, 2); go(); }");
  for (const [kind, word] of [
    ["type", "sprite"],
    ["number", "0x80"],
    ["comment", "// hi"],
    ["type", "void"],
    ["function", "main"],
    ["control", "if"],
    ["builtin", "key"],
    ["constant", "KEY_W"],
    ["builtin", "draw"],
    ["function", "go"],
  ])
    expect(html).toContain('<span class="hl-' + kind + '">' + word + "</span>");
  expect(html).not.toContain('hl-function">s<');
});
