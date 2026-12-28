import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try {
  for (const [mode, width,height] of [["click",1280,800],["drag",1280,800],["touch",390,844]]) {
    const mobile=mode==="touch";
    const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(22000);
    await page.route("**/analytics/v1/events",r=>r.fulfill({status:204}));
    await page.goto(process.env.URL||"http://127.0.0.1:5187/");
    await page.getByText("Nuevo desafío",{exact:true}).waitFor();
    await page.evaluate(async()=>{
      const {Board}=await import("/board.ts");
      const old=Board.prototype.point;
      Board.prototype.point=function(...a){window.__board=this;return old.apply(this,a)};
    });
    await page.getByText("Nuevo desafío",{exact:true}).click();
    await page.locator('[data-map-size="128"]').click();
    await page.getByText("Comenzar partida",{exact:true}).click();
    await page.locator(".hud").waitFor();
    const tap=async(x,y)=>mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y);
    await tap(width/2,height*.35);
    await page.waitForFunction(()=>!!window.__board);
    await page.getByTitle("Carreteras",{exact:true}).click();
    await page.getByRole("button",{name:/^Tierra/}).click();
    const p=await page.evaluate(async()=>{
      const {verticalTrace}=await import("/vertical-roads.ts"),{id,xy}=await import("/world.ts");
      const b=window.__board;
      let path;
      for(let y=10;y<b.w.n-10&&!path;y+=2)for(let x=10;x<b.w.n-10;x++){
        const a=id(x,y),z=id(x,y+6),p=verticalTrace(b.w,b.net,a,z,20);
        if(p.length===7 && p.every(i=>b.w.t[i]===0 && !b.net[i])){path=p;break}
      }
      if(!path)throw Error("No suitable vertical path");
      const [x,y]=xy(path[0]),end=xy(path.at(-1)),z=25;
      const distance=(end[1]-y)*z;
      let target;
      for(let py=95;py+distance<innerHeight-60&&!target;py+=15) for(let px=innerWidth*.5;px>=35;px-=25)
        if([0,.25,.5,.75,1].every(f=>document.elementFromPoint(px,py+distance*f)?.tagName==="CANVAS")){target=[px,py];break;}
      if(!target)throw Error("No free canvas area");
      b.x=x+(innerWidth*.5-target[0])/z;b.y=y+(innerHeight*.5-target[1])/z;b.z=z;b.dirty=true;
      return {p:path,start:target,end:[target[0],target[1]+distance],axis:x};
    });
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(p=>document.elementFromPoint(...p.start)?.tagName,p),"CANVAS");
    assert.equal(await page.evaluate(p=>document.elementFromPoint(...p.end)?.tagName,p),"CANVAS");
    if(mode==="drag"){
      await page.mouse.move(...p.start);await page.mouse.down();await page.mouse.move(...p.end,{steps:40});await page.mouse.up();
    }else{await tap(...p.start);await tap(...p.end)}
    const bubble=page.getByRole("dialog",{name:"Confirmar construcción"});
    await bubble.waitFor();
    assert.match(await bubble.innerText(),/Recta vertical/);
    const preview=await page.evaluate(()=>({p:window.__board.path,x:window.__board.previewX}));
    assert.deepEqual(preview.p,p.p);
    assert.equal(preview.x,p.axis);
    await page.screenshot({path:"/tmp/hexway-vertical-preview-"+mode+".png"});
    await bubble.getByRole("button",{name:/Confirmar|Construir/}).click();
    await page.waitForFunction(p=>p.p.slice(1).every((a,k)=>window.__board.net[p.p[k]]?.some(e=>e.to===a && e.straightX===p.axis)),p);
    const checked=await page.evaluate(async p=>{
      const {pivot,turnAngle}=await import("/geometry.ts"),b=window.__board;
      return p.p.every((i,k)=>pivot(b.net,i)[0]===p.axis&&(k===0||k===p.p.length-1||turnAngle(b.net,p.p[k-1],i,p.p[k+1])===0));
    },p);
    assert.equal(checked,true);
    await page.waitForTimeout(600);
    await page.screenshot({path:"/tmp/hexway-vertical-built-"+mode+".png"});
    await page.getByTitle("Guardar y salir").click();
    await page.getByText("Continuar partida",{exact:true}).waitFor();
    const stored=await page.evaluate(async p=>{const{games}=await import("/save.ts");return(await games()).some(s=>p.p.slice(1).every((i,k)=>s.net[p.p[k]]?.some(e=>e.to===i&&e.straightX===p.axis)));},p);
    assert.equal(stored,true);
    assert.deepEqual(errors,[]);
    console.log(mode,"aligned preview, construction, all pivots, zero turns, saved geometry verified");
    await page.close();
  }
}finally{await browser.close()}
