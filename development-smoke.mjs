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
    [390, 844],
    [1360, 840],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 1000,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(60000);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Nuevo desafío", { exact: true }).click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida", { exact: true }).click();
    await page.getByTitle("Estadísticas", { exact: true }).click();
    await page
      .getByRole("region", { name: "Misiones y financiación" })
      .waitFor();
    assert.match(
      await page
        .getByRole("region", { name: "Misiones y financiación" })
        .innerText(),
      /Conectar hospital.*\+700/s,
    );
    assert.match(
      await page
        .getByRole("region", { name: "Misiones y financiación" })
        .innerText(),
      /Conectividad regional/,
    );
    await page.getByText("4×", { exact: true }).click();
    await page
      .getByRole("region", { name: "Misiones y financiación" })
      .getByRole("button", { name: /^Hospital .+Sin acceso/ })
      .waitFor();
    await page
      .getByRole("region", { name: "Misiones y financiación" })
      .getByRole("button", { name: /^Hospital .+Sin acceso/ })
      .click();
    await page.getByText("Construir acceso", { exact: true }).waitFor();
    assert.match(
      await page.locator(".inspector").innerText(),
      /Hospital.*Pendiente de conexión/s,
    );
    await page.getByText("Construir acceso", { exact: true }).click();
    assert.match(await page.locator(".roads").innerText(), /Servicio/);
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida", { exact: true }).waitFor();
    const saved = await page.evaluate(
      async () => (await (await import("/save.ts")).games())[0],
    );
    assert.ok(saved.state.region.facilities.some((f) => f.kind === 5));
    assert.ok(saved.state.region.development.hospital >= 0);
    assert.deepEqual(errors, []);
    console.log("misiones UI", width, height, "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
