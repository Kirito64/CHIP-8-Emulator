import flightrunner from "./roms/flightrunner.ch8" with { type: "file" };
import minilightsout from "./roms/mini-lights-out.ch8" with { type: "file" };
import ghostEscape from "./roms/ghostEscape.ch8" with { type: "file" };
import superpong from "./roms/superpong.ch8" with { type: "file" };
import tank from "./roms/tank.ch8" with { type: "file" };
import tick from "./roms/tick.ch8" with { type: "file" };
// Archive tick rates are instructions per 60 Hz frame.
export const games = [
  {
    id: "flightrunner",
    preview: 440,
    color: "#94ffcc",
    url: flightrunner,
    title: "Flight Runner",
    author: "TodPunk",
    genre: "Arcade",
    ticks: 15,
    controls: "Steer with W / A / S / D. Stay between the walls.",
    profile: "octo",
  },
  {
    id: "mini-lights-out",
    preview: 160,
    color: "#ffbd81",
    url: minilightsout,
    title: "Mini Lights Out",
    author: "tobiasvl",
    genre: "Puzzle",
    ticks: 7,
    controls:
      "Press a keypad key to start. Choose filled squares to switch off all the lights.",
    profile: "octo",
  },
  {
    id: "tank",
    preview: 180,
    color: "#eff19c",
    url: tank,
    title: "Tank!",
    author: "Rectus",
    genre: "Two players",
    ticks: 200,
    controls: "Take turns. Adjust your shot with A / D and W / S. Fire with F.",
    profile: "octo",
  },
  {
    id: "ghostEscape",
    preview: 3520,
    color: "#adc2ff",
    url: ghostEscape,
    title: "Ghost Escape",
    author: "TomRintjema",
    genre: "Arcade",
    ticks: 7,
    controls: "Tap X to line up each sliding column with the last.",
    profile: "octo",
  },
  {
    id: "superpong",
    preview: 66,
    color: "#efaaff",
    url: superpong,
    title: "Super Pong",
    author: "offstatic",
    genre: "Sports",
    ticks: 30,
    controls: "Serve with E. Move the four paddles with W / A / S / D.",
    profile: "octo",
  },
  {
    id: "tick",
    preview: 30,
    color: "#80dcff",
    url: tick,
    title: "Tick",
    author: "StanislavDidus",
    genre: "Rhythm",
    ticks: 12,
    controls:
      "Tap Z when the circle overlaps the square. Enable sound to hear hits.",
    profile: "octo",
    quirks: { clearVF: true },
  },
].map((game) => ({ ...game, path: "roms/" + game.id + ".ch8" }));
export function gameFor(path) {
  return games.find((game) => game.path === path);
}
