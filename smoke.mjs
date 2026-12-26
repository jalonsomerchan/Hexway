import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (let [width, height] of [
    [1360, 840],
    [768, 1024],
    [390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 1000,
    });
    let errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Nuevo desafío").click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida").click();
    await page.waitForTimeout(600);
    await page.getByTitle("Carreteras").click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: "/tmp/hex" + width + ".png" });
    let points = await page.evaluate(async () => {
      let { generate, xy } = await import("/world.ts"),
        w = generate(0, 128),
        [x, y] = xy(w.cities[0].i),
        d = (i) => Math.hypot(xy(i)[0] - x, xy(i)[1] - y),
        [a, b] = xy(w.cities.slice(1).sort((a, b) => d(a.i) - d(b.i))[0].i),
        z = Math.max(
          7,
          Math.min(
            26,
            (innerWidth - 75) / (Math.abs(a - x) + 5),
            (innerHeight - 435) / (Math.abs(b - y) + 5),
          ),
        );
      return [-1, 1].map((m) => [
        innerWidth / 2 + (m * (a - x) * z) / 2,
        innerHeight / 2 - 107 + (m * (b - y) * z) / 2,
      ]);
    });
    for (let [x, y] of points) await page.mouse.click(x, y, { button: "left" });
    await page.locator(".roads .active").last().click();
    await page.waitForTimeout(300);
    assert.ok(!(await page.locator(".hud").innerText()).includes("10.000"));
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida").click();
    await page.locator(".dialog .menu").first().click();
    await page.getByTitle("Estadísticas").click();
    assert.ok(
      (await page.locator(".inspector").innerText()).includes("Mantenimiento"),
    );
    assert.deepEqual(errors, []);
    console.log(width, "ok");
    await page.close();
  }
} finally {
  await browser.close();
}
