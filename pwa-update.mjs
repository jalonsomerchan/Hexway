import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

// Simulate two deployments with the same ten-minute HTTP cache as Pages.
const root = resolve("dist");
const first = await readFile(resolve(root, "index.html"), "utf8");
const firstWorker = await readFile(resolve(root, "sw.js"), "utf8");
const hash = value => createHash("md5").update(value).digest("hex");
const second = first.replace("</head>", '<meta name="test-release" content="2"></head>');
const secondWorker = firstWorker.replace(/url:"index.html",revision:"[^"]+"/,
  'url:"index.html",revision:"' + hash(second) + '"');
assert.notEqual(firstWorker, secondWorker);
let version = 1, workerFetches = 0;
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
  const path = resolve(root, name);
  if (!path.startsWith(root + "/")) { res.writeHead(404).end(); return; }
  try {
    let body;
    if (name === "index.html") body = version === 1 ? first : second;
    else if (name === "sw.js") { workerFetches++; body = version === 1 ? firstWorker : secondWorker; }
    else body = await readFile(path);
    res.writeHead(200, {
      "Content-Type": ({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".woff2":"font/woff2",".webmanifest":"application/manifest+json"})[extname(name)] || "application/octet-stream",
      "Cache-Control":"max-age=600", ETag:'"' + hash(body) + '"',
    }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0,"127.0.0.1",r));
let browser;
try {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  browser = await chromium.launch(executablePath ? { executablePath, args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] } : { channel: "chrome" });
  const context = await browser.newContext({ viewport:{width:390,height:844},hasTouch:true,isMobile:true });
  const page = await context.newPage(), errors=[];
  page.on("pageerror", e => errors.push(String(e)));
  const read = () => page.evaluate(() => new Promise((ok,fail)=>{
    const req=indexedDB.open("HexWay",1);
    req.onerror=fail;
    req.onsuccess=()=>{const d=req.result, r=d.transaction("games").objectStore("games").getAll();r.onsuccess=()=>{ok(r.result);d.close()};r.onerror=fail};
  }));
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.equal(await page.evaluate(async ()=>(await navigator.serviceWorker.ready).updateViaCache),"none");
  await page.getByText("Modo libre",{exact:true}).click();
  await page.locator("[data-map-size]").first().click();
  await page.getByText("Comenzar partida").click();
  await page.locator(".hud").waitFor();
  await page.waitForFunction(()=>document.querySelector(".hud")?.innerText.includes("00:")&&!document.querySelector(".hud")?.innerText.includes("00:00"),{},{timeout:20000});
  const old=await read();
  assert.equal(old.length,1);
  const fetchesBefore=workerFetches;
  version=2;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await page.getByText("Actualización lista",{exact:false}).waitFor({timeout:20000});
  assert(workerFetches>fetchesBefore);
  assert.equal(await page.locator('meta[name="test-release"]').count(),0);
  await page.getByTitle("Guardar y salir").click();
  await page.locator('meta[name="test-release"]').waitFor({state:"attached",timeout:30000});
  await page.getByText("Continuar partida",{exact:true}).click();
  const saved=await read();
  assert.equal(saved[0].id,old[0].id);
  assert(saved[0].state.time>=old[0].state.time);
  assert.deepEqual(saved[0].net,old[0].net);
  await page.locator(".dialog .menu").first().click();
  await page.locator(".hud").waitFor();
  await page.getByTitle("Guardar y salir").click();
  await page.getByText("Continuar partida",{exact:true}).waitFor();
  await context.setOffline(true);
  await page.reload();
  await page.getByText("Continuar partida",{exact:true}).click();
  await page.locator(".dialog .menu").first().click();
  await page.locator(".hud").waitFor();
  assert.equal(await page.locator('meta[name="test-release"]').getAttribute("content"),"2");
  assert.deepEqual(errors,[]);
  console.log("PWA: actualización aplazada, escritura IndexedDB confirmada y recarga offline OK");
} finally { await browser?.close(); server.close(); }
