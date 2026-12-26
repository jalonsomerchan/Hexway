import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: "chrome" }),
  args: [
    "--no-sandbox",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  for (const [width, height, touch] of [
    [1360, 840, false],
    [390, 844, true],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      deviceScaleFactor: 1,
    });
    page.setDefaultTimeout(45000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page
      .getByText("Nuevo desafío", { exact: true })
      .click({ force: true });
    await page.locator('[data-map-size="480"]').click({ force: true });
    await page
      .getByText("Comenzar partida", { exact: true })
      .click({ force: true });
    await page
      .locator(".hud button")
      .filter({ has: page.locator("svg.lucide-pause") })
      .click({ force: true });
    assert.match(await page.locator(".hud").innerText(), /30[.\s]000/);
    await page.getByTitle("Carreteras", { exact: true }).click({ force: true });
    const points = await page.evaluate(async () => {
      const { generate, xy } = await import("/world.ts");
      const w = generate(0, 480),
        [x, y] = xy(w.cities[0].i);
      const d = (i) => Math.hypot(xy(i)[0] - x, xy(i)[1] - y);
      const [a, b] = xy(w.cities.slice(1).sort((a, b) => d(a.i) - d(b.i))[0].i);
      const min = Math.max(
        0.5,
        Math.min(
          4,
          (innerWidth / 480) * 0.94,
          (innerHeight / (480 * Math.sqrt(0.75))) * 0.94,
        ),
      );
      const z = Math.max(
        min,
        Math.min(
          26,
          (innerWidth - 75) / (Math.abs(a - x) + 5),
          (innerHeight - 540) / (Math.abs(b - y) + 5),
        ),
      );
      return [-1, 1].map((m) => [
        innerWidth / 2 + (m * (a - x) * z) / 2,
        innerHeight / 2 - 145 + (m * (b - y) * z) / 2,
      ]);
    });

    for (const [x, y] of points) {
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y, { button: "left" });
    }
    const bubble = page.getByRole("dialog", { name: "Confirmar construcción" });
    if (!(await bubble.count()))
      console.log(
        "HUD after attempted build",
        (await page.locator("body").innerText()).slice(-1800),
      );
    await bubble.waitFor({ timeout: 15000 });
    assert.match(await bubble.innerText(), /Obras · \d+ s/);
    await bubble
      .getByRole("button", { name: "Construir", exact: true })
      .click({ force: true });
    await bubble.waitFor({ state: "detached" });
    await page
      .locator(".alerts button")
      .filter({ hasText: /Obra ·/ })
      .waitFor();
    // Zoom out to the world overview and back to close-up, then pan away.
    const timings = await page.evaluate(async () => {
      const times = [];
      let previous = performance.now();
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        times.push(now - previous);
        previous = now;
      }
      return times.sort((a, b) => a - b);
    });
    for (let i = 0; i < 10; i++)
      await page.locator(".zoom button").nth(1).click({ force: true });
    if (!touch) {
      await page.mouse.move(width * 0.5, height * 0.35);
      await page.mouse.down({ button: "right" });
      await page.mouse.move(width * 0.3, height * 0.28, { steps: 10 });
      await page.mouse.up({ button: "right" });
    }
    for (let i = 0; i < 5; i++)
      await page.locator(".zoom button").first().click({ force: true });
    await page.getByTitle("Guardar y salir").click({ force: true });
    await page.getByText("Continuar partida", { exact: true }).waitFor();
    const stored = await page.evaluate(async () => {
      const { games } = await import("/save.ts");
      return (await games())[0];
    });
    assert.equal(stored.n, 480);
    assert.ok(Object.keys(stored.net).length >= 50);
    assert.ok(stored.state.ops.incidents.some((e) => e.project !== undefined));
    await page
      .getByText("Continuar partida", { exact: true })
      .click({ force: true });
    await page.locator(".dialog .menu").first().click({ force: true });
    await page
      .locator(".alerts button")
      .filter({ hasText: /Obra ·/ })
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "GIANT",
      width,
      height,
      "OK",
      Object.keys(stored.net).length,
      "nodes, saved/resumed; settled rAF ms median/p95/max",
      timings[15],
      timings[28],
      timings[29],
    );
    await page.close();
  }
} finally {
  await browser.close();
}
