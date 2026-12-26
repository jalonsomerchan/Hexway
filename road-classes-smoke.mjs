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
    page.setDefaultTimeout(25000);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Modo libre", { exact: true }).click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida", { exact: true }).click();
    await page.getByTitle("Carreteras", { exact: true }).click();
    const catalog = await page
      .locator(".roads .cards button")
      .allTextContents();
    assert.deepEqual(
      catalog.map((s) => s.trim().replace(/\d.*$/, "").trim()),
      [
        "Tierra",
        "Cemento",
        "Urbana",
        "Secundaria",
        "Nacional",
        "Vía rápida",
        "Autovía",
        "Autopista",
      ],
    );
    await page
      .getByRole("button", { name: "Estructuras", exact: true })
      .click();
    assert.ok(await page.getByRole("button", { name: /^Puente/ }).count());
    await page
      .getByRole("button", { name: "Predefinidas", exact: true })
      .click();
    assert.ok(await page.getByRole("button", { name: /^Diamante/ }).count());
    await page.getByRole("button", { name: "Carreteras", exact: true }).click();
    assert.equal(
      await page.getByRole("button", { name: /^Nacional/ }).count(),
      1,
    );
    assert.equal(
      await page.getByRole("button", { name: /^Vía rápida/ }).count(),
      1,
    );
    for (const n of ["Secundaria", "Tierra", "Cemento"])
      assert.equal(
        await page.getByRole("button", { name: new RegExp("^" + n) }).count(),
        1,
      );
    await page.getByRole("button", { name: /^Tierra/ }).click();
    assert.match(
      await page.locator(".roads").innerText(),
      /35 km\/h.*Seguridad baja.*25 veh\/día/,
    );
    const candidates = await page.evaluate(() => {
      const a = [];
      for (let y = 155; y < innerHeight * 0.52; y += 30)
        for (let x = 45; x < innerWidth - 45; x += 30)
          if (document.elementFromPoint(x, y)?.tagName === "CANVAS")
            a.push([x, y]);
      return a.sort(
        (a, b) =>
          Math.abs(a[0] - innerWidth / 2) +
          Math.abs(a[1] - innerHeight * 0.35) -
          Math.abs(b[0] - innerWidth / 2) -
          Math.abs(b[1] - innerHeight * 0.35),
      );
    });
    const tap = (x, y) =>
      touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    let start;
    for (const [x, y] of candidates) {
      await tap(x, y);
      if (
        (await page.locator(".roads").innerText()).includes(
          touch ? "Toca el destino" : "Botón izquierdo: destino",
        )
      ) {
        start = [x, y];
        break;
      }
    }
    assert.ok(start);
    const bubble = page.getByRole("dialog", { name: "Confirmar construcción" });
    for (const [x, y] of candidates) {
      await tap(x, y);
      if (await bubble.count()) break;
    }
    await bubble.waitFor();
    assert.match(await bubble.innerText(), /Tierra/);
    await bubble
      .getByRole("button", { name: "Construir", exact: true })
      .click();
    await bubble.waitFor({ state: "detached" });
    await page.getByTitle("Inspector", { exact: true }).click();
    await tap(...start);
    await page.getByText("Capacidad por sentido", { exact: true }).waitFor();
    assert.match(
      await page.locator(".safety-card").innerText(),
      /Seguridad nominal: Baja.*Capacidad por sentido.*25 veh\/día.*Saturación/s,
    );
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida", { exact: true }).waitFor();
    const saved = await page.evaluate(async () => {
      const { games } = await import("/save.ts");
      return (await games())[0];
    });
    assert.ok(
      Object.values(saved.net)
        .flat()
        .some((e) => e.type === 20),
    );
    assert.deepEqual(errors, []);
    console.log(
      width,
      height,
      "catalog, road construction, safety inspector, persistence OK",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
