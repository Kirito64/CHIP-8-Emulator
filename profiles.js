import { gameFor } from "./library.js";
export const profiles = {
  octo: {
    shiftX: false,
    clearVF: false,
    jumpX: false,
    waitDraw: false,
    increment: "x+1",
    wrap: true,
  },
  vip: {
    wrap: false,
    shiftX: false,
    clearVF: true,
    jumpX: false,
    waitDraw: true,
    increment: "x+1",
  },
  chip48: {
    wrap: false,
    shiftX: true,
    clearVF: false,
    jumpX: true,
    waitDraw: false,
    increment: "x",
  },
};
export function bundledProfile(name) {
  if (name === "compiled") return "octo";
  return gameFor(name)?.profile ?? (name === "blinky" ? "chip48" : "vip");
}
