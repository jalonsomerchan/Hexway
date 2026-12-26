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
const bubble = (p) => p.getByRole("dialog", { name: "Confirmar construcción" });
const hint = (p) => p.locator(".roads");
async function open(width, height, touch) {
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
  await page.getByText("Nuevo desafío", { exact: true }).click();
  await page.locator('[data-map-size="128"]').click();
  await page.getByText("Comenzar partida", { exact: true }).click();
  await page.getByTitle("Carreteras", { exact: true }).click();
  return { page, errors };
}
async function drag(c, x, y, dx, dy) {
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y, id: 1 }],
  });
  for (let j = 1; j <= 6; j++)
    await c.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + (dx * j) / 6, y: y + (dy * j) / 6, id: 1 }],
    });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}
async function pinch(c, x, y) {
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: x - 22, y, id: 1 },
      { x: x + 22, y, id: 2 },
    ],
  });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { x: x - 35, y, id: 1 },
      { x: x + 35, y, id: 2 },
    ],
  });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [{ x: x + 35, y, id: 2 }],
  });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}
async function candidates(page) {
  return page.evaluate(() => {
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
}
try {
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
  ]) {
    const { page, errors } = await open(width, height, true);
    const c = await page.context().newCDPSession(page);
    assert.match(await hint(page).innerText(), /arrastra para mover el mapa/);
    let [x, y] = (await candidates(page))[0];
    await drag(c, x, y, 34, 10);
    assert.equal(await bubble(page).count(), 0);
    assert.match(await hint(page).innerText(), /Toca inicio y destino/);
    // Two fingers without motion, then a pinch, must never start a road.
    await c.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: x - 20, y, id: 1 },
        { x: x + 20, y, id: 2 },
      ],
    });
    await c.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.match(await hint(page).innerText(), /Toca inicio y destino/);
    await pinch(c, x, y);
    assert.match(await hint(page).innerText(), /Toca inicio y destino/);
    for (const [a, b] of await candidates(page)) {
      await page.touchscreen.tap(a, b);
      if ((await hint(page).innerText()).includes("Toca el destino")) break;
    }
    assert.match(await hint(page).innerText(), /Toca el destino/);
    [x, y] = (await candidates(page))[0];
    await drag(c, x, y, -45, 15);
    assert.equal(await bubble(page).count(), 0);
    assert.match(await hint(page).innerText(), /Toca el destino/);
    await pinch(c, x, y);
    assert.match(await hint(page).innerText(), /Toca el destino/);
    for (const [a, b] of await candidates(page)) {
      await page.touchscreen.tap(a, b);
      if (await bubble(page).count()) break;
    }
    await bubble(page).waitFor();
    const before = await bubble(page).innerText();
    [x, y] = (await candidates(page))[0];
    await drag(c, x, y, 40, 0);
    assert.equal(await bubble(page).innerText(), before);
    // A third tap relocates the end but keeps a pending route instead of starting from scratch.
    for (const [a, b] of await candidates(page)) {
      await page.touchscreen.tap(a, b);
      if (
        (await bubble(page).count()) &&
        (await bubble(page).innerText()) !== before
      )
        break;
    }
    await bubble(page).waitFor();
    await bubble(page)
      .getByRole("button", { name: "Construir", exact: true })
      .tap();
    await bubble(page).waitFor({ state: "detached" });
    await page.getByTitle("Guardar y salir").tap();
    await page.getByText("Continuar partida", { exact: true }).waitFor();
    const saved = await page.evaluate(async () => {
      const { games } = await import("/save.ts");
      return (await games())[0];
    });
    assert.ok(Object.keys(saved.net).length > 2);
    assert.deepEqual(errors, []);
    console.log(
      "táctil",
      width,
      height,
      "OK",
      Object.keys(saved.net).length,
      "nodos",
    );
    await page.close();
  }
  // Mouse left-drag constructs; right-drag pans, including on hybrid devices.
  for (const hybrid of [false, true]) {
    const { page, errors } = await open(1360, 840, hybrid);
    let [x, y] = (await candidates(page))[0];
    await page.mouse.click(x, y, { button: "right" });
    assert.match(await hint(page).innerText(), /Botón izquierdo: construir/);
    await page.mouse.move(x, y);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(x + 80, y, { steps: 10 });
    await page.mouse.up({ button: "right" });
    assert.equal(await bubble(page).count(), 0);
    assert.match(await hint(page).innerText(), /Botón izquierdo: construir/);
    [x, y] = (await candidates(page))[0];
    await page.mouse.move(x, y);
    await page.mouse.down({ button: "left" });
    await page.mouse.move(x + 110, y, { steps: 10 });
    await page.mouse.up({ button: "left" });
    await bubble(page).waitFor();
    const before = await bubble(page).innerText();
    const beforeBounds = await bubble(page).boundingBox();
    [x, y] = (await candidates(page))[0];
    await page.mouse.move(x, y);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(x + 45, y + 10, { steps: 10 });
    await page.mouse.up({ button: "right" });
    assert.equal(await bubble(page).innerText(), before);
    await page.waitForTimeout(100);
    const afterBounds = await bubble(page).boundingBox();
    assert.ok(
      Math.abs(afterBounds.x - beforeBounds.x) > 10 ||
        Math.abs(afterBounds.y - beforeBounds.y) > 5,
      "Right drag should move preview with camera",
    );
    await bubble(page)
      .getByRole("button", { name: "Cancelar construcción" })
      .click();
    await bubble(page).waitFor({ state: "detached" });
    for (const [a, b] of await candidates(page)) {
      await page.mouse.click(a, b, { button: "left" });
      if ((await hint(page).innerText()).includes("Botón izquierdo: destino"))
        break;
    }
    assert.match(await hint(page).innerText(), /Botón izquierdo: destino/);
    for (const [a, b] of await candidates(page)) {
      await page.mouse.click(a, b, { button: "left" });
      if (await bubble(page).count()) break;
    }
    await bubble(page).waitFor();
    await bubble(page)
      .getByRole("button", { name: "Construir", exact: true })
      .click();
    await bubble(page).waitFor({ state: "detached" });
    await page.evaluate(async () => {
      const { Board } = await import("/board.ts");
      const original = Board.prototype.pan;
      window.__panCount = 0;
      Board.prototype.pan = function (...args) {
        window.__panCount++;
        return original.apply(this, args);
      };
    });
    for (const title of [
      "Navegar",
      "Señales",
      "Demoler",
      "Inspector",
      "Estadísticas",
      "Editar tramos",
    ]) {
      await page.getByTitle(title, { exact: true }).click();
      const lastCount = await page.evaluate(() => window.__panCount);
      [x, y] = (await candidates(page))[0];
      await page.mouse.move(x, y);
      await page.mouse.down({ button: "right" });
      await page.mouse.move(x + 45, y + 10, { steps: 6 });
      await page.mouse.up({ button: "right" });
      assert.ok(
        (await page.evaluate(() => window.__panCount)) > lastCount,
        title + ": right drag must pan",
      );
    }
    await page.getByTitle("Navegar", { exact: true }).click();
    const lastCount = await page.evaluate(() => window.__panCount);
    [x, y] = (await candidates(page))[0];
    await page.mouse.move(x, y);
    await page.mouse.down({ button: "left" });
    await page.mouse.move(x + 45, y + 10, { steps: 6 });
    await page.mouse.up({ button: "left" });
    assert.ok(
      (await page.evaluate(() => window.__panCount)) > lastCount,
      "Navigation supports both buttons",
    );
    assert.deepEqual(errors, []);
    console.log("ratón OK, híbrido:", hybrid);
    await page.close();
  }
} finally {
  await browser.close();
}
