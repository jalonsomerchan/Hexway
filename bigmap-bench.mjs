import { chromium } from "playwright";
import { createServer } from "vite";
import { writeFile } from "node:fs/promises";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5193 },
});
await server.listen();
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: "chrome" }),
  args: [
    "--no-sandbox",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--enable-precise-memory-info",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 840 },
    deviceScaleFactor: 1,
  });
  await page.route("**/index.html", (r) =>
    r.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await page.goto(server.resolvedUrls.local[0] + "index.html");
  const data = await page.evaluate(async (progressive) => {
    const { Sim } = await import("/sim.ts"),
      { generate, id, rand } = await import("/world.ts"),
      { build } = await import("/roads.ts"),
      { Board } = await import("/board.ts");
    const sorted = (xs) => [...xs].sort((a, b) => a - b);
    const median = (xs) => sorted(xs)[Math.floor(xs.length / 2)];
    let generation = [];
    for (const size of [256, 288, 384, 480]) {
      const times = [];
      let w;
      for (let q = 0; q < 5; q++) {
        const t = performance.now();
        w = generate(124 + q, size);
        times.push(performance.now() - t);
      }
      generation.push({ size, ms: median(times), cities: w.cities.length });
    }
    // Exactly the same 480×480 terrain, 36 city markers, 8,000 road nodes and
    // 3,000 moving vehicles regardless of generator changes in the tested revision.
    const w = generate(124, 256);
    w.n = 480;
    for (let y = 0; y < 480; y++)
      for (let x = 0; x < 480; x++)
        w.t[id(x, y)] = Math.floor(rand(id(x, y) + 64) * 8);
    w.cities = Array.from({ length: 36 }, (_, k) => ({
      i: id(16 + (k % 6) * 84, 16 + Math.floor(k / 6) * 84),
      name: "Ciudad " + (k + 1),
      type: k % 5,
      pop: 1100 + k * 37,
    }));
    let net = {},
      cars = [];
    for (let y = 0; y < 20; y++) {
      const p = Array.from({ length: 400 }, (_, x) => id(x + 20, y * 23 + 10));
      for (const i of p) w.t[i] = 0;
      net = build(w, net, p, 5).next;
      for (let k = 0; k < 150; k++)
        cars.push({
          id: cars.length + 1,
          p,
          k: k * 2,
          x: 0.1,
          s: 65,
          v: k % 3,
          l: 0,
          born: 0,
          wait: 0,
        });
    }
    const board = new Board();
    await board.init(document.body);
    board.app.ticker.stop();
    board.reset(w, net, false);
    const sim = new Sim(w, net, true);
    sim.state.cars = cars;
    const times = [];
    for (let k = 0; k < 40; k++) {
      const t = performance.now();
      sim.step(0);
      if (k >= 10) times.push(performance.now() - t);
    }
    const frame = () =>
      sim.state.cars.map((a) => [
        a.id,
        a.p[a.k],
        a.p[a.k + 1],
        a.x,
        a.v,
        a.l,
        a.s,
        a.p[a.k - 1] ?? -1,
        a.p[a.k + 2] ?? -1,
        -1,
        0,
        0,
      ]);
    board.update(frame());
    if (progressive) {
      // Keep the software renderer and workload identical; measure actual
      // requestAnimationFrame gaps separately from synchronous CPU submission.
      const measure = async (label, setup, maxFrames = 150) => {
        setup();
        const cpu = [],
          frameMs = [];
        let previous = performance.now();
        do {
          await new Promise((r) => requestAnimationFrame(r));
          const t = performance.now();
          frameMs.push(t - previous);
          previous = t;
          board.draw();
          board.move();
          board.app.render();
          cpu.push(performance.now() - t);
        } while (board.dirty && cpu.length < maxFrames);
        const summary = (xs) => ({
          median: median(xs),
          p95: sorted(xs)[
            Math.min(xs.length - 1, Math.ceil(xs.length * 0.95) - 1)
          ],
          max: Math.max(...xs),
        });
        return {
          label,
          frames: cpu.length,
          settled: !board.dirty,
          cpu: summary(cpu),
          frameMs: summary(frameMs),
          cache: board.sectors.size,
        };
      };
      const measurements = [];
      measurements.push(
        await measure("overview", () => {
          board.z = 1.5;
          board.x = 240;
          board.y = 208;
          board.dirty = true;
        }),
      );
      measurements.push(
        await measure("distant pan", () => {
          board.z = 8;
          board.x = 180;
          board.y = 180;
          board.dirty = true;
        }),
      );
      measurements.push(
        await measure("near zoom", () => {
          board.z = 14;
          board.dirty = true;
        }),
      );
      measurements.push(
        await measure("cold nearby pan", () => {
          board.x = 214;
          board.y = 200;
          board.dirty = true;
        }),
      );
      measurements.push(
        await measure("warm return", () => {
          board.x = 180;
          board.y = 180;
          board.dirty = true;
        }),
      );
      return {
        generation,
        networkNodes: Object.keys(net).length,
        vehicles: cars.length,
        measurements,
        stepMedianMs: median(times),
        stepP95Ms: sorted(times)[Math.floor(0.95 * times.length)],
      };
    }

    board.z = 8;
    board.x = 180;
    board.y = 180;
    const initial = performance.now();
    board.draw(true);
    board.move();
    board.app.render();
    const coldMs = performance.now() - initial;
    // Controlled panning over two alternating nearby viewports across sector boundaries.
    const pans = [];
    for (let k = 0; k < 16; k++) {
      board.x = 180 + (k % 2 ? 34 : 0);
      board.y = 180 + (k % 2 ? 20 : 0);
      board.dirty = true;
      const t = performance.now();
      board.draw(true);
      board.move();
      board.app.render();
      pans.push(performance.now() - t);
    }
    // Same-camera move cost including screen culling and vehicle geometry.
    const moves = [];
    for (let k = 0; k < 25; k++) {
      const t = performance.now();
      board.move();
      moves.push(performance.now() - t);
    }
    const textureBytes = () =>
      [...board.sectors.values()].reduce(
        (v, s) => v + s.texture.width * s.texture.height * 4,
        0,
      );
    const view = {
      coldMs,
      panMedianMs: median(pans),
      panP95Ms: sorted(pans)[Math.floor(0.95 * pans.length)],
      panSeries: pans,
      moveMedianMs: median(moves),
      activeTextures: [...board.sectors.values()].filter((s) => s.visible)
        .length,
      cachedTextures: board.sectors.size,
      overviewTextureMiB: board.overviewSprite
        ? (board.overviewSprite.texture.width *
            board.overviewSprite.texture.height *
            4) /
          1048576
        : 0,
      textureMiB: textureBytes() / 1048576,
      heapMB: performance.memory?.usedJSHeapSize / 1e6,
    };
    return {
      generation,
      networkNodes: Object.keys(net).length,
      vehicles: cars.length,
      stepMedianMs: median(times),
      stepP95Ms: sorted(times)[Math.floor(0.95 * times.length)],
      view,
    };
  }, !!process.env.PROGRESSIVE);
  console.log(JSON.stringify({ chrome: browser.version(), ...data }, null, 2));
  if (process.env.BENCH_OUTPUT)
    await writeFile(
      process.env.BENCH_OUTPUT,
      JSON.stringify({ chrome: browser.version(), ...data }, null, 2),
    );
} finally {
  await browser.close();
  await server.close();
}
