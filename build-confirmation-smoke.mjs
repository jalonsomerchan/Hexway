import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try {
  for (const [mode, width,height] of [["click",1280,800],["drag",1280,800],["touch",390,844]].filter(([mode])=>!process.env.MODE||mode===process.env.MODE)) {
    const mobile=mode==="touch";
    const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
    const errors=[];page.on("pageerror",e=>{errors.push(e.message);console.error("Page error",e.stack)});page.setDefaultTimeout(22000);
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
    await page.waitForTimeout(100);
    assert.match(await bubble.innerText(),/Recta vertical/);
    const layout=await page.evaluate(async()=>{
      const {intersectsSegment}=await import("/build-confirmation.ts");
      const {xy}=await import("/world.ts");
      const b=window.__board,el=document.querySelector(".build-bubble"),r=el.getBoundingClientRect();
      const p=b.path.map(i=>[(b.previewX-b.left)*b.z,(xy(i)[1]-b.top)*b.z]);
      const rect={x:r.left,y:r.top,w:r.width,h:r.height};
      const overlapping=p.slice(1).some((q,k)=>intersectsSegment(rect,[p[k],q]));
      const passthrough=!document.elementFromPoint(r.left+r.width/2,r.top+12)?.closest(".build-bubble");
      const inside=r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;
      return {overlapping,passthrough,inside};
    });
    assert.deepEqual(layout,{overlapping:false,passthrough:true,inside:true});
    await bubble.getByRole("button",{name:"Cancelar construcción",exact:true}).click();
    await bubble.waitFor({state:"detached"});
    await tap(...p.start);await tap(...p.end);
    await bubble.waitFor();
    const preview=await page.evaluate(()=>({p:window.__board.path,x:window.__board.previewX}));
    assert.deepEqual(preview.p,p.p);
    assert.equal(preview.x,p.axis);
    await page.screenshot({path:"/tmp/hexway-build-preview-"+mode+".png"});
    await bubble.getByRole("button",{name:/Confirmar|Construir/}).click();
    await page.waitForFunction(p=>p.p.slice(1).every((a,k)=>window.__board.net[p.p[k]]?.some(e=>e.to===a && e.straightX===p.axis)),p);
    const checked=await page.evaluate(async p=>{
      const {pivot,turnAngle}=await import("/geometry.ts"),b=window.__board;
      return p.p.every((i,k)=>pivot(b.net,i)[0]===p.axis&&(k===0||k===p.p.length-1||turnAngle(b.net,p.p[k-1],i,p.p[k+1])===0));
    },p);
    assert.equal(checked,true);
    await page.waitForTimeout(600);
    await page.screenshot({path:"/tmp/hexway-build-built-"+mode+".png"});
    assert.deepEqual(errors,[]);
    console.log(mode,"unobstructed footprint, pointer pass-through, cancel, confirm and resulting road verified");
    await page.close();
  }
}finally{await browser.close()}
