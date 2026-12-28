import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 for(const [width,height] of [[1280,800],[390,844]]){
   const mobile=width<600,page=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1});
   const errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(30000);
   await page.route("**/analytics/v1/events",r=>r.fulfill({status:204}));
   await page.goto(process.env.URL||"http://127.0.0.1:5189/");
   await page.getByText("Modo libre",{exact:true}).waitFor();
   await page.evaluate(async()=>{
     const {Board}=await import("/board.ts"),old=Board.prototype.point;
     Board.prototype.point=function(...a){window.__board=this;return old.apply(this,a)};
   });
   await page.getByText("Modo libre",{exact:true}).click();
   await page.locator('[data-map-size="128"]').click();
   await page.getByText("Comenzar partida",{exact:true}).click();
   await page.locator(".hud").waitFor();
   const tap=(x,y)=>mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y);
   await tap(width/2,height*.35); await page.waitForFunction(()=>window.__board!==undefined);
   const report=await page.evaluate(async()=>{
     const b=window.__board,{pivot}=await import("/geometry.ts"),{xy,near,dist}=await import("/world.ts");
     return b.w.cities.map(c=>{
       const road=b.net[c.i],nodes=Object.keys(b.net).map(Number).filter(i=>dist(c.i,i)<=(c.capital?11:6)),
         vertical=nodes.flatMap(i=>b.net[i].filter(e=>e.straightX!==undefined).map(e=>[i,e.to,e.straightX]));
       return {name:c.name,i:c.i,capital:c.capital||false,n:nodes.length,vertical:vertical.length,correct:vertical.every(([i,j,x])=>pivot(b.net,i)[0]===x&&pivot(b.net,j)[0]===x),
          horizontal:road.some(e=>[near(c.i)[0],near(c.i)[3]].includes(e.to)),centered:vertical.some(([i,,x])=>i===c.i&&x===xy(c.i)[0])};
     });
   });
   assert.ok(report.every(c=>c.vertical>0&&c.correct&&c.horizontal&&c.centered));
   assert.ok(report.filter(c=>!c.capital).every(c=>c.n<=16));
   assert.ok(report.find(c=>c.capital).n<=36);
   for(const city of [report.find(c=>c.capital),report.find(c=>!c.capital)]){
     await page.evaluate(async({i,capital})=>{
       const b=window.__board,{xy}=await import("/world.ts");
       const [x,y]=xy(i); b.z=Math.min(capital?30:45,innerWidth/(capital?19:11));b.x=x;b.y=y+30/b.z;b.dirty=true;
     },city);
     await page.waitForTimeout(1000);
     await page.screenshot({path:"/tmp/hexway-layout-"+(mobile?"touch":"desktop")+"-"+(city.capital?"capital":"town")+".png"});
   }
   await page.getByTitle("Guardar y salir").click();
   await page.getByText("Continuar partida",{exact:true}).waitFor();
   assert.ok(await page.evaluate(async()=>{const{games}=await import("/save.ts");return(await games()).some(s=>s.cities.every(c=>s.net[c.i]?.some(e=>e.straightX!==undefined)));}));
   assert.deepEqual(errors,[]);
   console.log(width+"px: "+report.length+" cities, centered vertical/horizontal streets, no excess roads, persisted");
   await page.close();
 }
}finally{await browser.close()}
