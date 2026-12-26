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
    page.setDefaultTimeout(6500);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Modo libre").click();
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
    await page.getByTitle("Inspector").click();
    const [x, y] = points[0];
    await page.mouse.click(x, y);
    const exact = (text) => page.getByText(text, { exact: true });
    await exact("Carriles y adelantamiento").click();
    await page.getByText("Tramo completo").click();
    await exact("2+2").click();
    await exact("Confirmar").click();
    await exact("Discontinua").click();
    await exact("Confirmar").click();
    await page
      .locator(".advanced button.active")
      .filter({ hasText: "Discontinua" })
      .waitFor();
    await page.waitForTimeout(200);
    await page.screenshot({ path: "/tmp/lanes" + width + ".png" });
    await exact("Carriles y adelantamiento").click();
    await exact("Provocar accidente").click();
    await exact("Grave").click();
    await exact("Retirar incidencia").waitFor();
    await page.screenshot({ path: "/tmp/event" + width + ".png" });
    await exact("Retirar incidencia").click();
    await page.getByTitle("Navegar").click();
    await page.getByTitle("Ajustes").click();
    await exact("Lluvia").click();
    await page.locator(".dialog header button").click();
    await page.getByTitle("Carreteras").click();
    await page.locator(".cards button").filter({ hasText: "Rotonda" }).click();
    let found = false;
    for (let k = 1; k <= 5 && !found; k++) {
      const [px, py] = await page.evaluate(
        async ({ k, width, height }) => {
          let { generate, xy } = await import("/world.ts"),
            { plan } = await import("/roads.ts"),
            w = generate(0, 128),
            first = w.cities[0].i,
            [x, y] = xy(first),
            d = (i) => Math.hypot(xy(i)[0] - x, xy(i)[1] - y),
            other = w.cities.slice(1).sort((a, b) => d(a.i) - d(b.i))[0].i,
            [a, b] = xy(other),
            z = Math.max(
              7,
              Math.min(
                26,
                (width - 75) / (Math.abs(a - x) + 5),
                (height - 435) / (Math.abs(b - y) + 5),
              ),
            ),
            [u, v] = xy(plan(w, first, other, 5)[k]);
          return [
            width / 2 + (u - (a + x) / 2) * z,
            height / 2 - 107 + (v - (b + y) / 2) * z,
          ];
        },
        { k, width, height },
      );
      await page.mouse.click(px, py, { button: "left" });
      found = await page.getByText("Crear ·").isVisible();
    }
    await page.getByText("Crear ·").click();
    await page.getByTitle("Navegar").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/round" + width + ".png" });
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida").click();
    await page.locator(".dialog .menu").first().click();
    const saved = await page.evaluate(async () => {
      const { games } = await import("/save.ts");
      const s = (await games())[0],
        edges = Object.values(s.net).flat();
      return [
        s.version,
        s.state.ops.weather,
        edges.some((e) => e.ring),
        edges.some((e) => e.passing && e.lanes === 2),
      ];
    });
    assert.deepEqual(saved, [2, 1, true, true]);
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
