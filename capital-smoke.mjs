import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: "chrome" }),
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  const mobile = process.env.MOBILE === "1";
  const page = await browser.newPage({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1280, height: 800 },
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(25000);
  await page.goto(process.env.URL || "http://localhost:5187/");
  await page.getByText("Modo libre", { exact: true }).click();
  await page.locator('[data-map-size="128"]').click();
  await page.getByText("Comenzar partida", { exact: true }).click();
  await page.locator(".hud").waitFor();
  const read = () =>
    page.evaluate(async () => {
      const { games } = await import("/save.ts");
      return (await games())[0];
    });
  await page.waitForTimeout(500);
  const a = await read(),
    capital = a.cities.find((c) => c.capital);
  assert.ok(capital && capital.pop >= 10000);
  assert.ok(
    Object.values(a.net)
      .flat()
      .some((e) => e.cross),
  );
  await page.getByTitle("Estadísticas", { exact: true }).click();
  await page.locator(".city-directory summary").click();
  await page
    .locator(".city-directory button")
    .filter({ hasText: capital.name + " · Capital" })
    .click();
  await page.getByRole("dialog", { name: capital.name }).waitFor();
  assert.match(
    await page.getByRole("dialog", { name: capital.name }).innerText(),
    /Capital regional/,
  );
  await page
    .getByRole("button", { name: "Centrar mapa en " + capital.name })
    .click();
  await page.getByTitle("Estadísticas", { exact: true }).click();
  await page.locator(".zoom button").first().click();
  await page.locator(".zoom button").first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({
    path: mobile
      ? "/tmp/hexway-capital-mobile.png"
      : "/tmp/hexway-capital-desktop.png",
  });
  await page.getByTitle("Carreteras", { exact: true }).click();
  assert.ok(
    await page
      .locator(".roads .cards")
      .getByRole("button", { name: /^Peatonal/ })
      .count(),
  );
  await page.getByTitle("Guardar y salir").click();
  await page.getByText("Continuar partida", { exact: true }).click();
  await page.locator(".dialog .menu").first().click();
  await page.locator(".hud").waitFor();
  const b = await read();
  assert.equal(b.cities.find((c) => c.capital).i, capital.i);
  assert.deepEqual(b.net, a.net);
  assert.deepEqual(errors, []);
  console.log(
    "capital, crossings, city directory, render and save/reopen verified on",
    mobile ? "mobile" : "desktop",
  );
} finally {
  await browser.close();
}
