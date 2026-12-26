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
    const touch = width < 1000;
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      deviceScaleFactor: 1,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(40000);
    await page.goto(process.env.URL || "http://localhost:5173/");
    await page.getByText("Nuevo desafío", { exact: true }).click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida", { exact: true }).click();
    await page.waitForTimeout(500);
    const candidates = await page.evaluate(async () => {
      const { generate, xy } = await import("/world.ts");
      const w = generate(0, 128);
      const [x, y] = xy(w.cities[0].i);
      const d = (i) => Math.hypot(xy(i)[0] - x, xy(i)[1] - y);
      const other = w.cities.slice(1).sort((a, b) => d(a.i) - d(b.i))[0],
        [u, v] = xy(other.i);
      const z = Math.max(
        7,
        Math.min(
          26,
          (innerWidth - 75) / (Math.abs(u - x) + 5),
          (innerHeight - 435) / (Math.abs(v - y) + 5),
        ),
      );
      return w.cities
        .map((c) => {
          const [cx, cy] = xy(c.i);
          return {
            name: c.name,
            pop: c.pop,
            x: innerWidth / 2 + (cx - (x + u) / 2) * z,
            y:
              innerHeight / 2 -
              107 +
              (cy - (y + v) / 2) * z -
              Math.min(69, z * 2.35),
          };
        })
        .filter(
          (c) =>
            document.elementFromPoint(c.x, c.y) ===
            document.querySelector("body > canvas"),
        );
    });
    assert.ok(candidates.length, JSON.stringify(candidates));
    const label = candidates[0];
    const click = (x, y) =>
      touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    if (!touch) {
      await page.mouse.click(label.x, label.y, { button: "right" });
      assert.equal(await page.locator("dialog[open]").count(), 0);
    }
    await click(label.x, label.y);
    const dialog = page.getByRole("dialog", { name: label.name, exact: true });
    await dialog.waitFor();
    assert.match(
      await dialog.innerText(),
      /Habitantes.*Conductores activos.*Bicicletas activas.*Peatones activos/s,
    );
    assert.ok(
      (await dialog.innerText()).includes(label.pop.toLocaleString("es-ES")),
    );
    assert.match(
      await dialog.innerText(),
      /Demanda \(intentos\).*Completados desde aquí.*No iniciados/s,
    );
    const bounds = await dialog.boundingBox();
    assert.ok(
      bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= width &&
        bounds.y + bounds.height <= height,
    );
    const scroll = await dialog.evaluate((el) => ({
      width: el.clientWidth,
      scroll: el.scrollWidth,
    }));
    assert.ok(scroll.scroll <= scroll.width + 3, JSON.stringify(scroll));
    if (touch)
      await dialog
        .getByRole("button", { name: "Cerrar estadísticas de ciudad" })
        .tap();
    else await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    // Dragging a label as a camera gesture does not open a modal.
    if (touch) {
      const session = await page.context().newCDPSession(page);
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: label.x, y: label.y, id: 1 }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: label.x + 37, y: label.y + 9, id: 1 }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      await page.mouse.move(label.x, label.y);
      await page.mouse.down({ button: "right" });
      await page.mouse.move(label.x + 37, label.y + 9, { steps: 5 });
      await page.mouse.up({ button: "right" });
    }
    assert.equal(await page.locator("dialog[open]").count(), 0);
    // Accessible directory opens the same modal and returns focus on close.
    await page.getByTitle("Estadísticas", { exact: true }).click();
    await page.locator(".city-directory summary").click();
    const button = page
      .locator(".city-directory button")
      .filter({ hasText: label.name })
      .first();
    await button.focus();
    await page.keyboard.press("Enter");
    await dialog.waitFor();
    assert.ok(
      await dialog
        .getByRole("button", { name: "Cerrar estadísticas de ciudad" })
        .evaluate((el) => document.activeElement === el),
    );
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.ok(await button.evaluate((el) => document.activeElement === el));
    assert.deepEqual(errors, []);
    console.log("city name modal", width, height, "OK", label.name);
    await page.close();
  }
} finally {
  await browser.close();
}
