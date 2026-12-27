import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({
  ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:"chrome"}),
  args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"],
});
try{
  const touch=process.env.MOBILE==="1";
  const page=await browser.newPage({viewport:touch?{width:390,height:844}:{width:1280,height:800},hasTouch:touch,isMobile:touch,deviceScaleFactor:1});
  const clickAt=(x,y)=>touch?page.touchscreen.tap(x,y):page.mouse.click(x,y);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(25000);
  await page.goto(process.env.URL||"http://localhost:5173/");
  await page.getByText("Modo libre",{exact:true}).click();
  await page.locator('[data-map-size="128"]').click();
  await page.getByText("Comenzar partida",{exact:true}).click();
  await page.locator(".hud").waitFor();
  await page.getByTitle("Carreteras",{exact:true}).click();
  await page.waitForTimeout(500);
  const read=()=>page.evaluate(async()=>{const {games}=await import("/save.ts");return (await games())[0]});
  const initial=await read();
  assert.ok(initial.cities.every(c=>initial.net[c.i]?.length));
  const pairs=await page.evaluate(async () => {
    const {generate,xy,near,dist}=await import("/world.ts");
    const {initialUrbanNetwork}=await import("/urban.ts");
    const w=generate(0,128,true),n=initialUrbanNetwork(w),a=w.cities[0], [x,y]=xy(a.i);
    const [u,v]=xy(w.cities.slice(1).sort((a,b)=>Math.hypot(xy(a.i)[0]-x,xy(a.i)[1]-y)-Math.hypot(xy(b.i)[0]-x,xy(b.i)[1]-y))[0].i);
    const z=Math.max(7,Math.min(26,(innerWidth-75)/(Math.abs(u-x)+5),(innerHeight-435)/(Math.abs(v-y)+5)));
    const px=i=>{const [sx,sy]=xy(i);return [innerWidth/2+(sx-(x+u)/2)*z,innerHeight/2-107+(sy-(y+v)/2)*z]};
    const onMap=i=>{const [sx,sy]=px(i);return sx>25 && sx<innerWidth-25 && sy>100 && sy<innerHeight-100};
    const pairs=[];
    for(const c of w.cities) for(const key of Object.keys(n)){
      const i=+key;if(dist(c.i,i)>3 || !onMap(i))continue;
      for(const j of near(i))if(dist(c.i,j)<=4&&onMap(j)&&!n[i].some(e=>e.to===j))pairs.push({i,j,a:px(i),b:px(j)});
    }
    return pairs;
  });
  assert.ok(pairs.length>=2);
  const choose=async name=>{await page.locator(".roads .cards").getByRole("button",{name:new RegExp("^"+name)}).click()};
  const bubble=page.getByRole("dialog",{name:"Confirmar construcción"});
  const draw=async p=>{
    console.log("points",p.a,p.b,await page.evaluate(p=>[p.a,p.b].map(([x,y])=>({tag:document.elementFromPoint(x,y)?.tagName,cls:document.elementFromPoint(x,y)?.className})),p));
    await clickAt(...p.a);await page.waitForTimeout(100);
    await clickAt(...p.b);await page.waitForTimeout(100);
    try { await bubble.waitFor({timeout:8000}); } catch(e) { console.log(await page.locator(".roads").innerText(),await page.locator(".msg").allTextContents());await page.screenshot({path:"/tmp/hexway-urban-test-error.png"});throw e; }
  };
  const visiblePair = async (excluded=[]) => page.evaluate(({pairs,excluded})=>pairs
    .filter(p=>!excluded.includes(p.i)&&!excluded.includes(p.j))
    .filter(p=>[p.a,p.b].every(([x,y])=>document.elementFromPoint(x,y)===document.querySelector("body > canvas")))
    .sort((a,b)=>a.a[1]-b.a[1])[0],{pairs,excluded});
  await choose("Peatonal");
  const first=await visiblePair();
  assert.ok(first,"visible city pair");
  await draw(first);
  assert.match(await bubble.innerText(),/Peatonal/);
  assert.match(await bubble.innerText(),/30 km\/h/);
  await bubble.getByRole("button",{name:"Construir",exact:true}).click();
  await bubble.waitFor({state:"detached"});
  await page.waitForTimeout(300);
  let current=await read();
  assert.equal(current.net[first.i].find(e=>e.to===first.j).type,25);
  console.log("Peatonal 30 construida y guardada");
  await choose("Nacional");
  const second=await visiblePair([first.i,first.j]);
  assert.ok(second,"second visible city pair");
  await draw(second);
  assert.match(await bubble.innerText(),/tramos urbanos/);
  await bubble.getByRole("button",{name:"Construir",exact:true}).click();
  await bubble.waitFor({state:"detached"});
  await page.waitForTimeout(300);
  current=await read();
  assert.equal(current.net[second.i].find(e=>e.to===second.j).type,2);
  console.log("Vía nacional en ciudad adaptada a urbana");
  await choose("Autovía");
  const third=await visiblePair();
  assert.ok(third);
  await clickAt(...third.a);
  await clickAt(...third.b);
  await page.locator(".msg").filter({hasText:"Dentro de la ciudad"}).waitFor();
  assert.equal(await bubble.count(),0);
  await page.screenshot({path:touch?"/tmp/hexway-urban-mobile.png":"/tmp/hexway-urban-screen.png"});
  await page.getByTitle("Guardar y salir").click();
  await page.getByText("Continuar partida",{exact:true}).click();
  await page.locator(".dialog .menu").first().click();
  await page.locator(".hud").waitFor();
  current=await read();
  assert.equal(current.net[first.i].find(e=>e.to===first.j).type,25);
  assert.deepEqual(errors,[]);
  console.log("Bloqueo de autovía, guardado y reanudación correctos");
  await page.close();
}finally{await browser.close()}
