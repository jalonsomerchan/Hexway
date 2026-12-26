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
  for (const [width, height] of [
    [1360, 840],
    [390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 1000,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(20000);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Nuevo desafío", { exact: true }).click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida", { exact: true }).click();
    await page.getByTitle("Carreteras", { exact: true }).click();
    const points = await page.evaluate(async () => {
      const { generate, xy } = await import("/world.ts"),
        w = generate(0, 128);
      const [x, y] = xy(w.cities[0].i),
        d = (i) => Math.hypot(xy(i)[0] - x, xy(i)[1] - y);
      const [a, b] = xy(w.cities.slice(1).sort((a, b) => d(a.i) - d(b.i))[0].i);
      const z = Math.max(
        7,
        Math.min(
          26,
          (innerWidth - 75) / (Math.abs(a - x) + 5),
          (innerHeight - 435) / (Math.abs(b - y) + 5),
        ),
      );
      const { pick } = await import("/world.ts");
      const cx = (a + x) / 2,
        cy = (b + y) / 2 + 107 / z;
      const candidates = [];
      for (let py = 140; py < innerHeight - 120; py += 20)
        for (let px = 60; px < innerWidth - 60; px += 20) {
          if (document.elementFromPoint(px, py)?.tagName !== "CANVAS") continue;
          const i = pick(
            cx + (px - innerWidth / 2) / z,
            cy + (py - innerHeight / 2) / z,
            w.n,
          );
          if (w.t[i] < 3) candidates.push({ i, px, py });
        }
      const first = candidates.sort(
        (q, r) =>
          Math.abs(q.px - innerWidth / 2) +
          Math.abs(q.py - 240) -
          Math.abs(r.px - innerWidth / 2) -
          Math.abs(r.py - 240),
      )[0];
      const second = candidates.find(
        (q) =>
          q.py === first.py &&
          Math.abs(q.px - first.px) > z * 3 &&
          Math.abs(q.px - first.px) < z * 8,
      );
      if (!first || !second) throw Error("No usable map points");
      return [
        [first.px, first.py],
        [second.px, second.py],
      ];
    });
    for (const [x, y] of points)
      await page.mouse.click(x, y, { button: "left" });
    const bubble = page.getByRole("dialog", { name: "Confirmar construcción" });
    await bubble.waitFor();
    assert.match(await bubble.innerText(), /monedas.*km/s);
    const bounds = await bubble.boundingBox();
    assert.ok(
      bounds.x >= 0 &&
        bounds.x + bounds.width <= width &&
        bounds.y >= 0 &&
        bounds.y + bounds.height <= height,
    );
    if (width === 390)
      await page.screenshot({
        path: "/tmp/hexway-safety-bubble-" + width + ".png",
      });
    await bubble.getByRole("button", { name: "Cancelar construcción" }).click();
    await bubble.waitFor({ state: "detached" });
    for (const [x, y] of points)
      await page.mouse.click(x, y, { button: "left" });
    await bubble
      .getByRole("button", { name: "Construir", exact: true })
      .click();
    await bubble.waitFor({ state: "detached" });
    await page.getByTitle("Inspector", { exact: true }).click();
    await page.mouse.click(...points[0]);
    await page.getByText("Seguridad vial", { exact: true }).waitFor();
    assert.match(
      await page.locator(".inspector").innerText(),
      /Límite.*Media real.*Excesos/s,
    );
    await page.getByText("Equipamiento de la vía", { exact: true }).click();
    await page.getByText("Meteo y densidad", { exact: true }).click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await page.getByLabel(/Guardarraíl ·/).click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await page.getByLabel(/Mediana ·/).click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await page.getByLabel(/Pasarela peatonal a desnivel ·/).click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await page.getByText(/Panel de dirección ·/).click();
    // Button inside the directional panel, not the inspector's city summary.
    const dest = page
      .getByLabel("Buscar destino del panel")
      .locator("..")
      .locator("button")
      .first();
    await dest.click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await page.screenshot({ path: "/tmp/hexway-equip-" + width + ".png" });
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida", { exact: true }).click();
    await page.locator(".dialog .menu").first().click();
    const saved = await page.evaluate(async () => {
      const { games } = await import("/save.ts");
      return (await games())[0];
    });
    const edges = Object.values(saved.net).flat();
    assert.ok(edges.some((e) => e.variableLimit === 2 && e.guideTo >= 0));
    assert.ok(
      edges.filter((e) => e.overpass && e.median && e.guardrail).length === 2,
    );
    assert.deepEqual(errors, []);
    console.log(width, height, "ok");
    await page.close();
  }
} finally {
  await browser.close();
}
