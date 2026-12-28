import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 for(const [width,height] of [[1280,800],[390,844]]){
   const mobile=width<600,page=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1});
   const errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(25000);
   await page.route("**/analytics/v1/events",r=>r.fulfill({status:204}));
   await page.addInitScript(()=>{const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);this.addEventListener("message",({data})=>{if(data?.s)window.__frame=data;})}}});
   await page.goto(process.env.URL||"http://127.0.0.1:5190/");
   await page.getByText("Continuar partida",{exact:true}).waitFor();
   const fixture=await page.evaluate(async()=>{
     const {generate,near}=await import("/world.ts"),{initialUrbanNetwork}=await import("/urban.ts");
     const {Sim}=await import("/sim.ts"),{command}=await import("/operations.ts"),{updatePair,pair}=await import("/mobility.ts"),{save}=await import("/save.ts");
     const w=generate(12,128,true),a=w.cities[0].i;
     let net=initialUrbanNetwork(w),b=net[a].find(e=>e.type===2).to;
     net=updatePair(net,[[a,b]],{lanes:2},{lanes:2}).next;
     const sim=new Sim(w,net,false);sim.state.region.nextFacility=Infinity;
     command(sim,{action:"random",value:1,i:a,j:b,cause:"Exceso de velocidad"});
     const id=Date.now()-10000;
     await save({id,version:2,seed:w.seed,n:w.n,cities:w.cities,net,state:sim.state,free:false,demand:1,lastPlayedAt:id,createdAt:id});
     return{id,a,b,token:pair(a,b),ev:sim.state.ops.incidents[0].id};
   });
   await page.getByText("Continuar partida",{exact:true}).click();
   await page.locator(".saved-resume").first().click();await page.locator(".hud").waitFor();
   await page.locator(".hud .row button").first().click();
   const open=()=>page.locator(".alerts button").filter({hasText:/Accidente leve.*Gestionar/}).first();
   await open().click();
   const card=page.getByLabel("Gestionar accidente",{exact:true});await card.waitFor();
   await card.getByRole("button",{name:"Contratar equipo de asistencia"}).click();
   await page.waitForFunction(()=>window.__frame?.s?.ops?.assistanceTeams===1);
   const cash=await page.evaluate(()=>window.__frame.s.cash);
   await card.getByRole("button",{name:/Enviar grúa del equipo/}).click();
   await page.waitForFunction(f=>window.__frame.s.ops.incidents.find(e=>e.id===f.ev)?.tow==="team",fixture);
   assert.equal(await page.evaluate(()=>window.__frame.s.cash),cash);
   await card.getByRole("button",{name:"Priorizar itinerarios alternativos"}).click();
   await page.waitForFunction(f=>window.__frame.s.ops.incidents.find(e=>e.id===f.ev)?.detour===true,fixture);
   await card.getByRole("button",{name:"Cortar toda la vía"}).click();
   await page.waitForFunction(f=>window.__frame.s.ops.incidents.find(e=>e.id===f.ev)?.closed===99,fixture);
   await card.getByRole("button",{name:"Mantener un carril libre"}).click();
   await page.waitForFunction(f=>window.__frame.s.ops.incidents.find(e=>e.id===f.ev)?.closed===1,fixture);
   await card.locator(".incident-title").first().scrollIntoViewIfNeeded();
   await page.screenshot({path:"/tmp/hexway-incidents-"+width+".png"});
   assert.equal(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   await page.getByTitle("Estadísticas",{exact:true}).click();
   await page.getByRole("button",{name:"Mapa de riesgo"}).click();
   await page.getByText(/Riesgo estimado: verde bajo/).waitFor();
   await page.getByRole("button",{name:"Mapa de colas"}).click();
   await page.getByTitle("Guardar y salir").click();
   await page.getByText("Continuar partida",{exact:true}).waitFor();
   const saved=await page.evaluate(async f=>{const{games}=await import("/save.ts");return(await games()).find(a=>a.id===f.id);},fixture);
   assert.equal(saved.state.ops.assistanceTeams,1);
   assert.equal(saved.state.ops.incidents.find(e=>e.id===fixture.ev).tow,"team");
   assert.equal(saved.state.ops.incidents.find(e=>e.id===fixture.ev).detour,true);
   assert.deepEqual(errors,[]);
   console.log(width+"px: team hired/debited, tow dispatched without extra fee, manual controls, predictive map, save verified");
   await page.close();
 }
}finally{await browser.close()}
