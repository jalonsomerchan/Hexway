import { preview } from "vite";
import { chromium } from "playwright";
const server = await preview({ preview: { host: "127.0.0.1", port: 5197 } });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  page.setDefaultTimeout(10000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("main");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.context().setOffline(true);
  await page.reload();
  await page.getByText("Modo libre").click();
  await page.getByText("Enorme").click();
  await page.locator('[data-map-size="128"]').click();
  await page.getByText("Comenzar partida").click();
  await page.waitForFunction(
    () =>
      document.querySelector(".hud")?.innerText.includes("00:") &&
      !document.querySelector(".hud")?.innerText.includes("00:00"),
  );
  console.log("PWA sin conexión: OK");
} finally {
  await browser.close();
  server.httpServer.close();
}
