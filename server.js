import app from "./index.html";

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT || 3000),
  routes: {
    "/": app,
    "/fishie.ch8": () => new Response(Bun.file("fishie.ch8")),
    "/blinky": () => new Response(Bun.file("blinky")),
  },
});
console.log(server.url.href);
