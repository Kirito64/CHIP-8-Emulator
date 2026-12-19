import { cp, rm } from "node:fs/promises";

// Only publish the browser bundle and ROMs. The two original games use
// fixed URLs served by server.js locally, outside the HTML import graph.
await rm("dist", { recursive: true, force: true });
await Bun.build({
  entrypoints: ["./index.html"],
  outdir: "./dist",
  target: "browser",
  minify: true,
});
for (const rom of ["fishie.ch8", "blinky"]) {
  await cp(rom, "dist/" + rom);
}
