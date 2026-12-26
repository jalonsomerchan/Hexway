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
    await page.getByText("Nuevo desafío", { exact: true }).click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida", { exact: true }).click();
    await page
      .locator(".hud button")
      .filter({ has: page.locator("svg.lucide-pause") })
      .click();
    await page.getByTitle("Carreteras", { exact: true }).click();
    let candidates = await page.evaluate(() => {
      const result = [];
      for (let y = 155; y < innerHeight * 0.53; y += 30)
        for (let x = 45; x < innerWidth - 45; x += 30)
          if (document.elementFromPoint(x, y)?.tagName === "CANVAS")
            result.push([x, y]);
      return result.sort(
        (a, b) =>
          Math.abs(a[0] - innerWidth / 2) +
          Math.abs(a[1] - innerHeight * 0.35) -
          Math.abs(b[0] - innerWidth / 2) -
          Math.abs(b[1] - innerHeight * 0.35),
      );
    });
    const bubble = page.getByRole("dialog", { name: "Confirmar construcción" });
    // Use the entry point available to each device. Mouse works patch was based on
    // b83b77e; integration inverts it to left, so allow explicit env selection.
    for (const [x, y] of candidates) {
      if (touch) await page.touchscreen.tap(x, y);
      else
        await page.mouse.click(x, y, {
          button: process.env.ROAD_BUTTON || "left",
        });
      if (await bubble.count()) break;
    }
    await bubble.waitFor();
    assert.match(await bubble.innerText(), /Obras · \d+ s/);
    await bubble
      .getByRole("button", { name: "Construir", exact: true })
      .click();
    await bubble.waitFor({ state: "detached" });
    const alert = page.locator(".alerts button").filter({ hasText: /Obra ·/ });
    await alert.waitFor();
    assert.equal(await alert.count(), 1);
    let text = await alert.innerText();
    await page.waitForTimeout(500);
    assert.equal(
      await alert.innerText(),
      text,
      "la pausa mantiene la duración",
    );
    await alert.click();
    await page.getByText(/Obra de construcción/).waitFor();
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida", { exact: true }).waitFor();
    const stored = await page.evaluate(async () => {
      const { games } = await import("/save.ts");
      return (await games())[0];
    });
    const work = stored.state.ops.incidents.filter(
      (e) => e.project !== undefined,
    );
    assert.ok(work.length > 0);
    assert.equal(new Set(work.map((e) => e.project)).size, 1);
    await page
      .getByText("Continuar partida", { exact: true })
      .click({ force: true });
    await page.locator(".dialog .menu").first().click({ force: true });
    await alert.waitFor();
    await page
      .getByRole("button", { name: "4×", exact: true })
      .click({ force: true });
    await alert.waitFor({ state: "detached", timeout: 45000 });
    assert.deepEqual(errors, []);
    console.log(
      "OBRAS",
      width,
      height,
      "OK",
      work.length,
      "tramos, pausa, guardado, restauración y finalización",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
