import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" }),
  args: ["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"],
});
try {
  const mobile = process.env.MOBILE === "1";
  const page = await browser.newPage({ viewport: mobile ? {width:390,height:844} : {width:1280,height:800},
    hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1 });
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  // Observe real worker messages without changing simulation/game input.
  await page.addInitScript(()=>{
    const NativeWorker=window.Worker;
    window.Worker=class extends NativeWorker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({data})=>{
          if (!data?.s) return;
          window.__gameFrame=data;
          if (data.save) window.__gameSave=data;
          if (data.cityActive) window.__gameActive=data.cityActive;
        });
      }
    };
  });
  await page.route("https://idbuslad-express-alonapi.apps-5.websson.cloud/analytics/v1/events", r=>r.fulfill({status:204}));
  await page.goto(process.env.URL || "http://localhost:5187/");
  await page.getByText("Modo libre",{exact:true}).click();
  await page.locator('[data-map-size="128"]').click();
  await page.getByText("Comenzar partida",{exact:true}).click();
  await page.locator(".hud").waitFor();
  await page.waitForFunction(()=>window.__gameSave?.net && window.__gameSave?.cities?.length);
  await page.waitForFunction(()=>window.__gameActive?.sites && Object.values(window.__gameActive.sites).some(a=>a[0]>0),{},{timeout:20000});
  assert.equal(await page.evaluate(()=>window.__gameFrame.s.done),0);
  const target=await page.evaluate(async()=>{
    const {xy,dist}=await import("/world.ts");
    const {net,cities}=window.__gameSave;
    const mixed=Object.keys(net).map(Number).filter(i=>net[i].length>=3 &&
      net[i].some(e=>e.type===25)&&net[i].some(e=>e.type===2));
    const city=cities.find(c=>mixed.some(i=>dist(c.i,i)<=2));
    const node=mixed.find(i=>dist(city.i,i)<=2);
    const [x,y]=xy(cities[0].i);
    const [u,v]=xy(cities.slice(1).sort((a,b)=>Math.hypot(xy(a.i)[0]-x,xy(a.i)[1]-y)-Math.hypot(xy(b.i)[0]-x,xy(b.i)[1]-y))[0].i);
    const z=Math.max(7,Math.min(26,(innerWidth-75)/(Math.abs(u-x)+5),(innerHeight-435)/(Math.abs(v-y)+5)));
    const [cx,cy]=xy(city.i),[nx,ny]=xy(node);
    return {city:city.i,name:city.name,node,x:innerWidth/2+(nx-cx)*z,y:innerHeight/2+(ny-cy)*z,types:net[node].map(e=>e.type)};
  });
  await page.getByTitle("Estadísticas",{exact:true}).click();
  await page.locator(".city-directory summary").click();
  await page.locator(".city-directory button").filter({hasText:target.name}).first().click();
  const dialog=page.getByRole("dialog",{name:target.name});
  await dialog.waitFor();
  await dialog.getByRole("button",{name:"Centrar mapa en "+target.name}).click();
  await page.getByTitle("Estadísticas",{exact:true}).click();
  await page.getByTitle("Carreteras",{exact:true}).click();
  await page.getByRole("button",{name:"Estructuras",exact:true}).click();
  await page.locator(".roads .cards").getByRole("button",{name:/^Rotonda/}).click();
  const hit=await page.evaluate(p=>document.elementFromPoint(p.x,p.y)?.tagName,target);
  assert.equal(hit,"CANVAS");
  if (mobile) await page.touchscreen.tap(target.x,target.y);
  else await page.mouse.click(target.x,target.y);
  const bubble=page.getByRole("dialog",{name:"Confirmar construcción"});
  await bubble.waitFor();
  assert.match(await bubble.innerText(),/Rotonda/);
  assert.match(await bubble.innerText(),/300 monedas/);
  await bubble.getByRole("button",{name:"Construir",exact:true}).click();
  await page.waitForFunction(node=>window.__gameSave?.net?.[node]?.every(e=>e.ring===1),target.node);
  assert.deepEqual(await page.evaluate(node=>window.__gameSave.net[node].map(e=>e.type),target.node),target.types);
  await page.getByTitle("Guardar y salir").click();
  await page.getByText("Continuar partida",{exact:true}).click();
  await page.locator(".dialog .menu").first().click();
  await page.locator(".hud").waitFor();
  await page.waitForFunction(node=>window.__gameSave?.net?.[node]?.every(e=>e.ring===1),target.node);
  assert.deepEqual(errors,[]);
  console.log("Urban mixed-use roundabout, cost, local city traffic and saved state verified:", mobile?"mobile":"desktop");
}finally{await browser.close()}
