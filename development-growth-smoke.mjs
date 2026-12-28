import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({
 ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:"chrome"}),
 args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"],
});
try{
 const mobile=process.env.MOBILE==="1";
 const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(25000);
 await page.route("https://idbuslad-express-alonapi.apps-5.websson.cloud/analytics/v1/events",r=>r.fulfill({status:204}));
 await page.addInitScript(()=>{
   const NativeWorker=window.Worker;
   window.Worker=class extends NativeWorker{
     constructor(...a){super(...a);this.addEventListener("message",({data})=>{if(data?.s)window.__frame=data;});}
   };
 });
 await page.goto(process.env.URL||"http://localhost:5187/");
 await page.getByText("Continuar partida",{exact:true}).waitFor();
 const fixture=await page.evaluate(async()=>{
   const {generate,xy,dist}=await import("/world.ts");
   const {initialUrbanNetwork}=await import("/urban.ts");
   const {buildCityRoad,planCityRoad}=await import("/roads.ts");
   const {Sim}=await import("/sim.ts");
   const {recordRegionalTrip}=await import("/development.ts");
   const {metric}=await import("/operations.ts");
   const {save}=await import("/save.ts");
   const w=generate(12,128,true), [a,b,z]=w.cities;
   let n=initialUrbanNetwork(w);
   n=buildCityRoad(w,n,planCityRoad(w,a.i,b.i,22),22).next;
   const sim=new Sim(w,n,false), s=sim.state; s.time=419.8;
   s.region.nextFacility=Infinity;
   for(let k=0;k<8;k++) recordRegionalTrip(sim,a.i,b.i,0,400,0);
   const [x,y]=xy(a.i);
   const cityNode=Object.keys(n).map(Number).find(i=>dist(a.i,i)<=2&&i!==a.i&&xy(i)[1]>=y&&n[i][0]?.type===2);
   const neighbor=n[cityNode][0].to;
   metric(s.ops,cityNode,neighbor,s.time).wear=80;
   metric(s.ops,neighbor,cityNode,s.time).wear=55;
   const [u,v]=xy(w.cities.slice(1).sort((a,b)=>Math.hypot(xy(a.i)[0]-x,xy(a.i)[1]-y)-Math.hypot(xy(b.i)[0]-x,xy(b.i)[1]-y))[0].i);
   const zoom=Math.max(7,Math.min(26,(innerWidth-75)/(Math.abs(u-x)+5),(innerHeight-435)/(Math.abs(v-y)+5))),[px,py]=xy(cityNode);
   const id=Date.now()-10000;
   await save({id,version:2,seed:w.seed,n:w.n,cities:w.cities,net:n,state:s,free:false,demand:1,lastPlayedAt:id,createdAt:id});
   return {id,city:a.i,name:a.name,other:b.i,isolated:z.i,pop:a.pop,isolatedPop:z.pop,node:cityNode,neighbor,point:[innerWidth/2+(px-x)*zoom,innerHeight/2+(py-y)*zoom]};
 });
 await page.getByText("Continuar partida",{exact:true}).click();
 await page.locator(".saved-slot .saved-resume").first().click();
 await page.locator(".hud").waitFor();
 await page.waitForFunction(()=>window.__frame?.s?.week>=2);
 const advanced=await page.evaluate(async f=>{
   const {cityRadius,dist}=await import("/world.ts"), d=window.__frame;
   const industry=d.s.region.facilities.find(o=>o.kind===4);
   return {pop:d.cities.find(c=>c.i===f.city).pop,isolated:d.cities.find(c=>c.i===f.isolated).pop,
     industry:!!industry&&d.cities.every(c=>dist(c.i,industry.i)>cityRadius(c)),growth:d.s.region.development.growthReport[f.city]};
 },fixture);
 assert.ok(advanced.pop>fixture.pop);
 assert.equal(advanced.isolated,fixture.isolatedPop);
 assert.equal(advanced.growth.reason,"growing");
 assert.equal(advanced.industry,true);
 await page.locator(".hud .row button").first().click(); // stop changes while confirming repair cost
 await page.getByTitle("Estadísticas",{exact:true}).click();
 await page.getByText("Circunvalaciones",{exact:true}).waitFor();
 await page.getByText(/Esperando 8 viajes de paso/).waitFor();
 await page.locator(".city-directory summary").click();
 await page.locator(".city-directory button").filter({hasText:fixture.name}).first().click();
 const dialog=page.getByRole("dialog",{name:fixture.name});
 await dialog.waitFor();
 assert.match(await dialog.locator(".city-growth").innerText(),/\+\d+ habitantes/);
 await page.getByRole("button",{name:"Centrar mapa en "+fixture.name}).click();
 await page.getByTitle("Estadísticas",{exact:true}).click();
 await page.getByTitle("Inspector",{exact:true}).click();
 assert.equal(await page.evaluate(p=>document.elementFromPoint(...p)?.tagName,fixture.point),"CANVAS");
 if(mobile)await page.touchscreen.tap(...fixture.point);else await page.mouse.click(...fixture.point);
 const inspector=page.locator(".inspector");
 await inspector.locator(".road-condition").waitFor();
 assert.match(await inspector.locator(".road-condition").innerText(),/20% · Crítico/);
 const cash=await page.evaluate(()=>window.__frame.s.cash);
 const repair=inspector.getByRole("button",{name:"Reparar firme · 120 monedas"});
 await repair.click();
 await page.waitForFunction(f=>window.__frame.s.ops.incidents.some(a=>a.kind===2&&[a.i,a.j].includes(f.node)&&[a.i,a.j].includes(f.neighbor)),fixture);
 assert.equal(await page.evaluate(()=>window.__frame.s.cash),cash-120);
 await page.locator(".hud .row button").last().click(); // 4×
 await page.waitForFunction(f=>{
   const s=window.__frame.s;
   return s.time>438 && !s.ops.incidents.some(a=>a.kind===2&&[a.i,a.j].includes(f.node)&&[a.i,a.j].includes(f.neighbor));
 },fixture,{timeout:35000});
 await page.getByTitle("Guardar y salir").click();
 await page.getByText("Continuar partida",{exact:true}).waitFor();
 const stored=await page.evaluate(async id=>{const{games}=await import("/save.ts");return(await games()).find(a=>a.id===id);},fixture.id);
 assert.ok(stored.state.ops.stats[fixture.node+"-"+fixture.neighbor].wear<2);
 assert.ok(stored.state.region.development.growthReport[fixture.city].added>0);
 assert.ok(stored.state.region.facilities.some(f=>f.kind===4));
 assert.deepEqual(errors,[]);
 console.log("Weekly growth, industry placement, bypass mission UI, real repair charge and saved repaired condition verified:",mobile?"mobile":"desktop");
}finally{await browser.close()}
