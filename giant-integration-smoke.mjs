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
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(45000);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Modo libre", { exact: true }).click();
    await page.locator('[data-map-size="480"]').click();
    // Observe the actual Board instance for screen coordinates; interactions
    // below still use the real browser input and controls.
    await page.evaluate(async () => {
      const { Board } = await import("/board.ts");
      const reset = Board.prototype.reset;
      Board.prototype.reset = function (...args) {
        window.__giantBoard = this;
        return reset.apply(this, args);
      };
    });
    await page.getByText("Comenzar partida", { exact: true }).click();
    await page.waitForFunction(() => window.__giantBoard?.w.n === 480);
    await page.waitForTimeout(300);
    const label = await page.evaluate(() => {
      const b = window.__giantBoard;
      return b.labels.children
        .map((g, k) => ({
          x: g.x,
          y: g.y,
          name: b.w.cities[k].name,
          pop: b.w.cities[k].pop,
        }))
        .find(
          (a, k) =>
            b.labels.children[k].visible &&
            document.elementFromPoint(a.x, a.y)?.tagName === "CANVAS",
        );
    });
    assert.ok(label, "Visible city label on giant map");
    const tap = (x, y) =>
      touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    await tap(label.x, label.y);
    const city = page.getByRole("dialog", { name: label.name, exact: true });
    await city.waitFor();
    assert.match(
      await city.innerText(),
      /Habitantes.*Conductores activos.*Bicicletas activas/s,
    );
    await city
      .getByRole("button", { name: "Cerrar estadísticas de ciudad" })
      .click();
    await page.getByTitle("Carreteras", { exact: true }).click();
    await page.getByRole("button", { name: "Rurales", exact: true }).click();
    await page.getByRole("button", { name: /^Tierra/ }).click();
    const points = await page.evaluate(() => {
      const b = window.__giantBoard,
        a = [];
      for (let y = 150; y < innerHeight * 0.52; y += 22)
        for (let x = 45; x < innerWidth - 45; x += 22) {
          if (document.elementFromPoint(x, y)?.tagName !== "CANVAS") continue;
          const i = b.point(x, y);
          if (i !== undefined && b.w.t[i] < 3) a.push([x, y, i]);
        }
      return a.sort(
        (a, b) =>
          Math.abs(a[0] - innerWidth / 2) +
          Math.abs(a[1] - innerHeight * 0.35) -
          Math.abs(b[0] - innerWidth / 2) -
          Math.abs(b[1] - innerHeight * 0.35),
      );
    });
    assert.ok(points.length > 1);
    const bubble = page.getByRole("dialog", { name: "Confirmar construcción" });
    for (const [x, y] of points) {
      await tap(x, y);
      if (await bubble.count()) break;
    }
    await bubble.waitFor();
    assert.match(await bubble.innerText(), /Tierra.*Obras/s);
    await bubble
      .getByRole("button", { name: "Construir", exact: true })
      .click();
    await bubble.waitFor({ state: "detached" });
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida", { exact: true }).waitFor();
    const saved = await page.evaluate(async () => {
      const { games } = await import("/save.ts");
      return (await games())[0];
    });
    assert.equal(saved.n, 480);
    assert.equal(saved.cities.length, 36);
    assert.ok(
      Object.values(saved.net)
        .flat()
        .some((e) => e.type === 20),
    );
    assert.ok(saved.state.cityTraffic.sites);
    assert.deepEqual(errors, []);
    console.log("giant + city stats + rural road + works", width, height, "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
