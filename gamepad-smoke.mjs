import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" }),
  args: ["--no-sandbox", "--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  page.setDefaultTimeout(25000);
  await page.addInitScript(() => {
    const axes = [0,0,0,0], buttons = Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
    const pad = {index:0, id:"Emulated Steam Input standard", mapping:"standard", connected:true, axes, buttons};
    window.testPad = pad;
    Object.defineProperty(navigator,"getGamepads",{value:()=>pad.connected?[pad]:[null]});
  });
  await page.goto(process.env.URL || "http://localhost:5173/");
  await page.bringToFront();
  await page.getByText("Nuevo desafío",{exact:true}).waitFor();
  await page.waitForTimeout(300);
  async function frames(n=3){ await page.evaluate(n=>new Promise(r=>{const f=()=>--n<=0?r():requestAnimationFrame(f);requestAnimationFrame(f)}),n); }
  async function press(b,hold=3){
    await page.evaluate(b=>Object.assign(window.testPad.buttons[b],{pressed:true,value:1}),b);
    await frames(hold);
    await page.evaluate(b=>Object.assign(window.testPad.buttons[b],{pressed:false,value:0}),b);
    await frames(3);
  }
  async function focused(){ return page.evaluate(()=>({text:document.activeElement?.textContent?.trim().slice(0,100),size:document.activeElement?.getAttribute("data-map-size"),title:document.activeElement?.title})); }
  await press(0);
  await page.locator(".dialog").waitFor();
  assert.match(await page.locator(".dialog header").innerText(),/Nuevo desafío/);
  console.log("Mando: inicio desde el menú");
  // Navigate the real setup screen with D-pad. Starting at the selected scenario,
  // find the first map row, move to the smallest map and start.
  let f=await focused();
  for(let n=0;n<10&&!f.size;n++){await press(13);f=await focused();}
  assert.ok(f.size,JSON.stringify(f));
  for(let n=0;n<8&&f.size!=="128";n++){await press(14);f=await focused();}
  if(f.size!=="128"){await press(12);f=await focused();for(let n=0;n<8&&f.size!=="128";n++){await press(14);f=await focused();}}
  assert.equal(f.size,"128",JSON.stringify(f));
  await press(0);
  for(let n=0;n<14&&!f.text?.includes("Comenzar partida");n++){await press(13);f=await focused();}
  if(!f.text?.includes("Comenzar partida")){ await press(15); f=await focused(); }
  assert.match(f.text,/Comenzar partida/);
  await press(0);
  await page.locator(".hud").waitFor();
  await page.waitForTimeout(500);
  await press(2);
  await page.locator(".roads").waitFor();
  assert.match(await page.locator(".roads").innerText(),/A · marca inicio y destino/);
  // Move the cursor through Gamepad API axes (never inject a mouse click).
  async function moveCursor(tx,ty){
    await page.evaluate(async ({tx,ty})=>{
      const pad=window.testPad, peek=()=>{const t=new DOMMatrix(getComputedStyle(document.querySelector(".pad-cursor")).transform);return [t.e,t.f]};
      for(let k=0;k<200;k++){
        const [x,y]=peek(),dx=tx-x,dy=ty-y,d=Math.hypot(dx,dy);
        if(d<5) break;
        const m=Math.max(.24,Math.min(1,d/65));
        pad.axes[2]=dx/d*m;pad.axes[3]=dy/d*m;
        await new Promise(requestAnimationFrame);
      }
      pad.axes[2]=pad.axes[3]=0;
    },{tx,ty});
    await frames();
  }
  const pos=await page.evaluate(()=>{const t=new DOMMatrix(getComputedStyle(document.querySelector(".pad-cursor")).transform);return [t.e,t.f]});
  // Cursor begins near center; choose visible canvas, not HUD or road panel.
  const testPoints=await page.evaluate(()=>{const pts=[];for(let y=175;y<380;y+=35)for(let x=360;x<930;x+=45)if(document.elementFromPoint(x,y)?.tagName==="CANVAS")pts.push([x,y]);return pts;});
  let chosen=null;
  for(const [x,y] of testPoints.slice(0,18)){
    await moveCursor(x,y);
    await press(0);
    if((await page.locator(".roads").innerText()).includes("A · marca destino")){chosen=[x,y];break;}
  }
  assert.ok(chosen,"origin via A");
  const [x,y]=chosen;
  for(const [dx,dy] of [[48,0],[0,40],[-50,0],[90,30],[0,-50]]){
    await moveCursor(x+dx,y+dy);
    await press(0);
    if(await page.locator(".build-bubble").count())break;
  }
  await page.locator(".build-bubble").waitFor();
  const money = await page.locator(".hud span").first().innerText();
  await press(0,14); // held confirmation must not repeat
  await page.locator(".build-bubble").waitFor({state:"detached"});
  assert.notEqual(await page.locator(".hud span").first().innerText(),money);
  console.log("Mando: carretera inicio/destino/confirmación",pos);
  // Camera movement and zoom are actual analog inputs.
  await moveCursor(650,300);
  const marker = () => page.locator(".pad-hex").evaluate(e=>({hidden:e.hidden,width:parseFloat(e.style.width),transform:e.style.transform}));
  let before = await marker();
  assert.equal(before.hidden,false);
  await page.evaluate(()=>window.testPad.axes[0]=.8);
  await frames(8);
  await page.evaluate(()=>window.testPad.axes[0]=0);
  await frames();
  let after = await marker();
  assert.notEqual(after.transform,before.transform,"camera pans under fixed cursor");
  assert.equal(after.width,before.width);
  await page.evaluate(()=>Object.assign(window.testPad.buttons[7],{value:1,pressed:true}));
  await frames(8);
  await page.evaluate(()=>Object.assign(window.testPad.buttons[7],{value:0,pressed:false}));
  await frames();
  assert.ok((await marker()).width>after.width,"RT zooms in");
  await press(1); // clear route/tool if needed
  // D-pad selects UI, B returns to map; Start opens pause/settings.
  await press(13);
  assert.ok(await page.evaluate(()=>document.activeElement?.tagName==="BUTTON"));
  await press(1);
  await press(9);
  await page.locator(".dialog").waitFor();
  assert.match(await page.locator(".dialog header").innerText(),/Ajustes/);
  await press(1);
  await page.locator(".dialog").waitFor({state:"detached"});
  await press(2);
  await press(5); // next tool
  await press(4); // return to road
  await page.locator(".roads").waitFor();
  await page.screenshot({path:"/tmp/hexway-gamepad-active.png"});
  const mini = await page.locator("canvas.mini").boundingBox();
  await moveCursor(mini.x+mini.width*.7,mini.y+mini.height*.4);
  assert.equal((await marker()).hidden,true,"minimap is not confused with map canvas");
  await press(0);
  assert.match(await page.locator(".roads").innerText(),/A · marca inicio y destino/,"minimap recenters without starting a road");
  await page.evaluate(()=>window.testPad.connected=false);
  await frames();
  assert.equal(await page.locator("body").evaluate(el=>el.classList.contains("gamepad-active")),false);
  await page.evaluate(()=>{window.testPad.connected=true;Object.assign(window.testPad.buttons[0],{pressed:true,value:1})});
  await frames(6);
  assert.equal(await page.locator("body").evaluate(el=>el.classList.contains("gamepad-active")),false);
  await page.evaluate(()=>Object.assign(window.testPad.buttons[0],{pressed:false,value:0}));
  await frames();
  await page.getByTitle("Navegar",{exact:true}).click();
  assert.equal(await page.locator(".roads").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Mando: menú, desconexión/reconexión y ratón OK");
  await page.screenshot({path:"/tmp/hexway-gamepad-final.png"});
  await page.close();
} finally { await browser.close(); }
