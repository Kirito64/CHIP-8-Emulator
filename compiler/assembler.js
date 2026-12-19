// Stage 4: give every label an address, then encode the bytes.
import { CompileError } from "./lexer.js";

const START = 0x200;
const ROOM = 4096 - START;
const hex = (n, width) => n.toString(16).toUpperCase().padStart(width, "0");

export function assemble({ code, data, variables }) {
  // Pass 1: lay instructions out from 0x200, then data after the code.
  const labels = new Map();
  let address = START;
  for (const item of code) {
    if (item.label) labels.set(item.label, address);
    else if (item.op !== undefined) address += 2;
  }
  const codeEnd = address;
  for (const block of data) {
    labels.set(block.label, address);
    address += block.bytes.length;
  }
  const size = address - START;
  if (size > ROOM)
    throw new CompileError("The program needs " + size + " bytes but CHIP-8 has room for " + ROOM, { line: 1, col: 1 });

  // Pass 2: fill in addresses and build the listing and source map.
  const bytes = new Uint8Array(size);
  const listing = [];
  const lines = new Map();
  address = START;
  for (const item of code) {
    if (item.label) {
      listing.push({ kind: "label", text: item.label + ":" });
      continue;
    }
    if (item.comment) {
      listing.push({ kind: "comment", text: "; " + item.comment });
      continue;
    }
    let op = item.op;
    if (item.ref) {
      const target = labels.get(item.ref);
      if (target === undefined) throw new Error("Internal: unknown label " + item.ref);
      op |= target + item.offset;
    }
    bytes[address - START] = op >> 8;
    bytes[address - START + 1] = op & 255;
    listing.push({ kind: "code", address, word: hex(op, 4), text: item.text, line: item.line });
    lines.set(address, item.line);
    address += 2;
  }
  for (const block of data) {
    listing.push({ kind: "label", text: block.label + ":" });
    bytes.set(block.bytes, address - START);
    for (let i = 0; i < block.bytes.length; i += 8) {
      const row = block.bytes.slice(i, i + 8);
      listing.push({
        kind: "data",
        address: address + i,
        word: row.map((b) => hex(b, 2)).join(" "),
        text: i ? "" : "; " + block.text,
        line: block.line,
      });
    }
    address += block.bytes.length;
  }
  return {
    bytes,
    listing,
    lines,
    labels,
    codeSize: codeEnd - START,
    dataSize: address - codeEnd,
    variables: variables.map((v) => ({
      ...v,
      where: /^V[0-9A-F]$/.test(v.where) ? v.where : "$" + hex(labels.get(v.where), 3),
    })),
  };
}

export function formatListing(listing) {
  return listing
    .map((l) =>
      l.kind === "label"
        ? l.text
        : l.kind === "comment"
          ? "    " + l.text
          : "    " + hex(l.address, 3) + "  " + l.word.padEnd(5) + "  " + l.text,
    )
    .join("\n");
}
