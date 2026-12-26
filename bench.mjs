import { chromium } from "playwright";
import { createServer } from "vite";
import { writeFile } from "node:fs/promises";
const server = await createServer({
  server: { port: 5193, host: "127.0.0.1" },
});
await server.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-precise-memory-info"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  await page.route("**/index.html", (r) =>
    r.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await page.goto(server.resolvedUrls.local[0] + "index.html");

  const data = await page.evaluate(async () => {
    const { Sim } = await import("/sim.ts"),
      { generate, id } = await import("/world.ts"),
      { build } = await import("/roads.ts"),
      { Board } = await import("/board.ts");
    let board = new Board();
    await board.init(document.body);
    const results = [];
    for (const n of [1000, 5000, 10000]) {
      let w = generate(124, 256),
        net = {},
        cars = [];
      for (let y = 0; y < n / 200; y++) {
        let p = Array.from({ length: 250 }, (_, x) => id(x, 4 * y + 10));
        for (let i of p) w.t[i] = 0;
        net = build(w, net, p, 5).next;
        for (let k = 0; k < 200; k++)
          cars.push({
            id: cars.length,
            p,
            k,
            x: 0.1,
            s: 65,
            v: 0,
            l: 0,
            born: 0,
            wait: 0,
          });
      }
      board.app.ticker.stop();
      let sim = new Sim(w, net, true);
      sim.state.cars = cars;
      board.reset(w, net, false);
      board.z = 13;
      board.x = 100;
      board.y = 10 + n / 200;
      board.draw();
      board.update(
        cars.map((a) => [
          a.id,
          a.p[a.k],
          a.p[a.k + 1],
          a.x,
          a.v,
          a.l,
          a.s,
          a.p[a.k - 1] ?? -1,
          a.p[a.k + 2] ?? -1,
        ]),
      );
      let times = [];
      for (let i = 0; i < 60; i++) {
        let t = performance.now();
        sim.step(0);
        if (i >= 10) times.push(performance.now() - t);
      }
      let start = performance.now(),
        cpu = 0;
      for (let i = 0; i < 90; i++) {
        await new Promise(requestAnimationFrame);
        let t = performance.now();
        board.pan(2, 1);
        board.update(
          cars.map((a) => [
            a.id,
            a.p[a.k],
            a.p[a.k + 1],
            a.x,
            a.v,
            a.l,
            a.s,
            a.p[a.k - 1] ?? -1,
            a.p[a.k + 2] ?? -1,
          ]),
        );
        board.draw();
        board.move();
        board.app.render();
        cpu += performance.now() - t;
      }
      results.push({
        n,
        stepMs: times.reduce((a, b) => a + b) / 50,
        p95: times.sort((a, b) => a - b)[47],
        cpuMs: cpu / 90,
        fps: 90000 / (performance.now() - start),
        heapMB: performance.memory.usedJSHeapSize / 1e6,
      });
    }
    return results;
  });
  console.table(data);
  await writeFile(
    "benchmark.json",
    JSON.stringify({ chrome: browser.version(), data }, null, 2),
  );
} finally {
  await browser.close();
  await server.close();
}
