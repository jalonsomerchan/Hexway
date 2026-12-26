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
  const page = await browser.newPage({
    viewport: { width: 1360, height: 840 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(25000);
  await page.goto(process.env.URL || "http://localhost:5173/");
  await page.getByText("Modo libre", { exact: true }).click();
  await page.locator('[data-map-size="128"]').click();
  await page.getByText("Comenzar partida", { exact: true }).click();
  await page.getByTitle("Carreteras", { exact: true }).click();
  assert.equal(
    await page.getByRole("button", { name: /^Variante/ }).count(),
    1,
  );
  assert.equal(
    await page.getByRole("button", { name: /^Circunvalación/ }).count(),
    1,
  );
  await page.getByRole("button", { name: "Urbana", exact: true }).click();
  await page.getByRole("button", { name: /^Travesía/ }).click();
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
  for (const [x, y] of candidates) {
    await page.mouse.click(x, y, { button: "left" });
    if (
      (await page.locator(".roads").innerText()).includes(
        "Botón izquierdo: destino",
      )
    )
      break;
  }
  const bubble = page.getByRole("dialog", { name: "Confirmar construcción" });
  for (const [x, y] of candidates) {
    await page.mouse.click(x, y, { button: "left" });
    if (await bubble.count()) break;
  }
  await bubble.waitFor();
  assert.match(await bubble.innerText(), /Travesía/);
  await bubble.getByRole("button", { name: "Construir", exact: true }).click();
  await bubble.waitFor({ state: "detached" });
  if (
    !(await page
      .getByRole("button", { name: "Enlaces de autovía", exact: true })
      .count())
  )
    await page.getByTitle("Carreteras", { exact: true }).click();
  await page
    .getByRole("button", { name: "Enlaces de autovía", exact: true })
    .click();
  assert.equal(
    await page.getByRole("button", { name: /Diamante con avenida/ }).count(),
    1,
  );
  assert.equal(
    await page
      .getByRole("button", { name: /Diamante con glorietas turbo/ })
      .count(),
    1,
  );
  assert.equal(
    await page.getByRole("button", { name: /Enlace direccional en T/ }).count(),
    1,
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
      .some((e) => e.type === 16),
  );
  assert.deepEqual(errors, []);
  console.log(
    "browser smoke: new road cards, construction, prefab catalog, persist OK",
  );
} finally {
  await browser.close();
}
