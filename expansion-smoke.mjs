import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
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
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.setDefaultTimeout(6000);
    const exact = (text) => page.getByText(text, { exact: true });
    const title = (text) => page.getByTitle(text, { exact: true });
    await page.goto("http://localhost:5173/");
    await exact("Modo libre").click();
    await page.locator('[data-map-size="128"]').click();
    await exact("Comenzar partida").click();
    await page.waitForTimeout(500);
    await title("Carreteras").click();
    await exact("Enlaces de autovía").click();
    await page.locator(".catalog button").nth(2).click();
    const center = [width / 2, height * 0.34];
    await page.mouse.click(...center);
    await title("Rotar 60°").click();
    await title("Invertir").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: "/tmp/prefab" + width + ".png" });
    await page.locator(".toolbox .active").click();
    await title("Navegar").click();
    const save = async () =>
      await page.evaluate(async () => {
        let { games } = await import("/save.ts");
        let s = (await games())[0];
        return {
          size: Object.keys(s.net).length,
          spent: s.state.spent,
          roads: Object.values(s.net)
            .flat()
            .filter((e) => e.type === 6).length,
        };
      });
    await page.waitForTimeout(250);
    const before = await save();
    assert.ok(before.size > 10 && before.spent > 0 && before.roads > 0);
    await title("Deshacer").click();
    await page.waitForTimeout(200);
    assert.equal((await save()).size, 0);
    await title("Rehacer").click();
    await page.waitForTimeout(250);
    assert.deepEqual(await save(), before);
    await title("Editar tramos").click();
    await exact("Completa").click();
    await page.mouse.click(...center);
    await page.waitForTimeout(250);
    await page.screenshot({ path: "/tmp/batch" + width + ".png" });
    await page.locator(".toolbox .active").click();
    await title("Navegar").click();
    await page.mouse.move(...center);
    await page.mouse.wheel(0, -1100);
    await page.waitForTimeout(450);
    await page.screenshot({ path: "/tmp/placed" + width + ".png" });
    assert.deepEqual(errors, []);
    console.log(width, before);
    await page.close();
  }
} finally {
  await browser.close();
}
