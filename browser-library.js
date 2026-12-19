import { Chip8 } from "./cpu.js";
import { games } from "./library.js";

// Render the thumbnails with isolated CPUs so browsing never advances a saved game.
async function preview(canvas, game) {
  const response = await fetch(game.url);
  if (!response.ok) throw Error("Preview unavailable");
  const c = new Chip8(
    new Uint8Array(await response.arrayBuffer()),
    game.profile,
    game.quirks,
  );
  for (let t = 0; t < game.preview; t++) {
    c.tick();
    if (game.id === "mini-lights-out" && t === 40) c.key(1, true);
    if (game.id === "mini-lights-out" && t === 52) c.key(1, false);
    for (let j = 0; j < game.ticks; j++) {
      // Ghost Escape polls X once per column update. Stop each bar at mid-screen.
      if (game.id === "ghostEscape" && c.opcode === 0xe09e)
        c.key(0, c.v[4] === 16);
      if (!c.step()) break;
    }
  }
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = game.color;
  c.pixels.forEach((on, i) => {
    if (on) ctx.fillRect(i % 64, i >> 6, 1, 1);
  });
}

export function setupLibrary(select, launch, pause) {
  const dialog = document.querySelector("#library");
  const list = dialog.querySelector(".games");
  const search = dialog.querySelector("input");
  let resume;
  for (const game of games) {
    select.add(new Option(game.title, game.path));
    const card = document.createElement("button");
    card.type = "button";
    card.dataset.game = game.id;
    card.innerHTML =
      '<canvas width="64" height="32" aria-hidden="true"></canvas><strong></strong><small></small>';
    card.querySelector("strong").textContent = game.title;
    card.querySelector("small").textContent = game.genre + " · " + game.author;
    card.onclick = () => {
      resume = null;
      dialog.close();
      select.value = game.path;
      launch();
    };
    list.append(card);
  }
  search.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      dialog.close();
    }
  };
  search.oninput = () => {
    const term = search.value.toLowerCase().trim();
    for (const card of list.children)
      card.hidden = !card.textContent.toLowerCase().includes(term);
    dialog.querySelector("p").hidden = !!list.querySelector(
      "button:not([hidden])",
    );
  };
  let initialized = false;
  document.querySelector("#browse").onclick = () => {
    resume = pause();
    search.value = "";
    search.oninput();
    dialog.showModal();
    if (!initialized) {
      initialized = true;
      games.forEach((game, i) =>
        preview(list.children[i].querySelector("canvas"), game).catch((error) =>
          console.warn(game.title, error),
        ),
      );
    }
  };
  dialog.onclose = () => resume?.();
  dialog.querySelector("#close").onclick = () => dialog.close();
}
