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
    [768, 1024],
    [390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 1000,
    });
    let errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Nuevo desafío", { exact: true }).click();
    await page.getByText("Corredor logístico", { exact: true }).click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida", { exact: true }).click();
    await page.locator(".facility-alert").first().waitFor();
    await page.locator(".facility-alert").first().click();
    assert.ok(
      (await page.locator(".inspector").innerText()).includes(
        "Pendiente de conexión",
      ),
    );
    await page.getByText("Construir acceso", { exact: true }).click();
    assert.ok((await page.locator(".roads").innerText()).includes("Servicio"));
    await page.getByTitle("Estadísticas", { exact: true }).click();
    await page.getByText("Tomar nueva referencia", { exact: true }).click();
    await page.getByText("Capturar después", { exact: true }).waitFor();
    const bounds = await page.locator(".dock").boundingBox();
    assert.ok(bounds.x >= -1 && bounds.x + bounds.width <= width + 1);
    assert.deepEqual(errors, []);
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida", { exact: true }).click();
    await page.locator(".dialog .menu").first().click();
    await page.locator(".facility-alert").first().waitFor();
    const data = await page.evaluate(async () => {
      let { games } = await import("/save.ts");
      let a = (await games())[0];
      return {
        scenario: a.state.region.scenario,
        facilities: a.state.region.facilities.length,
        region: a.state.region.baseline,
        network: Object.keys(a.net).length,
      };
    });
    assert.equal(data.scenario, 2);
    assert.ok(data.facilities && data.network > 0);
    assert.ok(data.region);
    assert.deepEqual(errors, []);
    console.log(width, height, "ok", JSON.stringify(data));
    await page.close();
  }
} finally {
  await browser.close();
}
