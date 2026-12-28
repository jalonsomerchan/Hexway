import test from "node:test";
import assert from "node:assert/strict";
import { id, xy, near, generate, layer } from "./world.ts";
import { build, planCityRoad, buildCityRoad, route } from "./roads.ts";
import { pivot, trajectory, turnAngle, section, bend } from "./geometry.ts";
import { verticalTrace, verticalGesture } from "./vertical-roads.ts";
import { constructionPlan, activeClosures } from "./construction.ts";
import { Sim } from "./sim.ts";
import { migrate } from "./migration.ts";
import { problem, ring, pair } from "./mobility.ts";
const world = () => {const w=generate(12,128); w.t.fill(0);w.cities=[];return w;};
for (const y of [20,21]) for (const dy of [2,4,30]) {
  test("eje vertical recto desde fila "+y+" por "+dy+" hexágonos",()=>{
    const w=world(),start=id(60,y),end=id(60,y+dy);
    const p=planCityRoad(w,start,end,19);
    assert.equal(p.length,dy+1);
    assert.deepEqual(planCityRoad(w,end,start,19),[...p].reverse());
    const b=buildCityRoad(w,{},p,19), n=b.next;
    assert.equal(problem(n),"");
    assert.equal(b.error,"");
    assert.ok(b.total>0);
    assert.ok(p.slice(1).every((a,k)=>near(p[k]).includes(a)));
    assert.deepEqual(route(n,start,end,0),p);
    assert.deepEqual(route(n,end,start,0),[...p].reverse());
    const axis=xy(start)[0];
    for (let k=0;k<p.length;k++) {
      assert.equal(pivot(n,p[k])[0],axis);
      if(k>0 && k<p.length-1) {
        assert.equal(turnAngle(n,p[k-1],p[k],p[k+1]),0);
        const c=bend(p[k-1],p[k],p[k+1],n);
        for(let t=0;t<=1;t+=.1) assert.ok(Math.abs(c.at(t).x-axis)<1e-10);
      }
    }
    for (const q of [p,[...p].reverse()]) for (let k=0;k<q.length-1;k++) {
      const expected=axis-(q===p?1:-1)*section(n,q[k],q[k+1]).offset(0);
      for(let t=0;t<=1;t+=.1){
        const pose=trajectory(n,q[k-1]??-1,q[k],q[k+1],q[k+2]??-1,t,0);
        assert.ok(Math.abs(pose.x-expected)<1e-10);
        assert.ok(Math.abs(Math.cos(pose.angle))<1e-10);
      }
    }
    assert.equal(constructionPlan({},n,p).links.length,dy);
    const s=new Sim(w,n,true);
    const old=migrate({version:2,id:1,n:w.n,seed:w.seed,cities:[],state:structuredClone(s.state),net:JSON.parse(JSON.stringify(n)),free:true,demand:1});
    assert.deepEqual(old.net,n);
    assert.equal(pivot(old.net,p[1])[0],axis);
    assert.deepEqual(route(n,start,end,0,{},-1,activeClosures([],0,n,{[pair(p[1],p[2])]:true})),[]);
  });
}
test("reserva, agua y zona de ciudad impiden una recta sobre el borde; sin agujeros en el mapa",()=>{
  const w=world(),a=id(60,20),b=id(60,26);
  w.t[id(60,21)]=7;
  assert.deepEqual(verticalTrace(w,{},a,b,19),[]);
  let p=planCityRoad(w,a,b,19);
  assert.ok(p.every(i=>w.t[i]!==7));
  const n=buildCityRoad(w,{},p,19).next;
  assert.ok(Object.values(n).flat().every(e=>e.straightX===undefined));
  w.t[id(60,21)]=4;
  assert.deepEqual(verticalTrace(w,{},a,b,19),[]);
  w.t.fill(0);
  w.cities=[{i:id(60,24),name:"Villa",type:0,pop:1000}];
  assert.deepEqual(verticalTrace(w,{},a,b,6),[]);
  assert.deepEqual(verticalTrace(w,{},id(0,20),id(0,26),19),[]);
});
test("extensiones, cruces, puentes y geometría antigua no alterada",()=>{
  const w=world(),a=id(60,20),b=id(60,24),c=id(60,30);
  const p=planCityRoad(w,a,b,19);
  let n=buildCityRoad(w,{},p,19).next;
  const extension=planCityRoad(w,b,c,19,false,n);
  n=buildCityRoad(w,n,extension,19).next;
  assert.ok([...p,...extension].every(i=>pivot(n,i)[0]===60));
  const mid=p[1], branch=near(mid)[3];
  n=buildCityRoad(w,n,[mid,branch],19).next;
  assert.equal(pivot(n,mid)[0],60);
  assert.ok(route(n,a,branch,0).length);
  const r=ring(n,mid,1,1,false,w);
  assert.equal(r.error,"");
  assert.deepEqual(pivot(r.next,mid),xy(mid));
  const bridgeType=13;
  const over=buildCityRoad(w,{},planCityRoad(w,a,c,bridgeType),bridgeType).next;
  const projected=Object.keys(over).map(Number);
  assert.ok(projected.some(i=>i>=2*layer));
  assert.ok(projected.every(i=>pivot(over,i)[0]===60));
  const legacy=build(w,{},p,19).next;
  assert.ok(Object.values(legacy).flat().every(e=>e.straightX===undefined));
  assert.ok(p.some(i=>pivot(legacy,i)[0]!==60));
});
test("el ratón puede terminar el gesto alineado sin alterar curvas voluntarias",()=>{
  const w=world(),a=id(60,20),b=id(60,26),p=verticalTrace(w,{},a,b,19);
  assert.ok(verticalGesture(p.slice(0,-1),b));
  assert.equal(verticalGesture([a,id(63,21)],b),false);
  assert.equal(verticalGesture([a,id(60,24),id(60,22)],b),false);
});
test("circulación real en la recta, sin penalizarla como curva",()=>{
  const w=world(),a=id(60,20),b=id(60,38),p=planCityRoad(w,a,b,19);
  const net=buildCityRoad(w,{},p,19).next,sim=new Sim(w,net,true);
  sim.state.region.nextFacility=Infinity;
  sim.state.cars.push({id:1,p,k:0,x:0,s:60,v:0,l:0,wait:0,born:0});
  let max=0,k=0;
  for(let i=0;i<300;i++){
    sim.step(0);
    const v=sim.state.cars.find(c=>c.id===1);
    if(v){max=Math.max(max,v.s);k=Math.max(k,v.k);}
  }
  assert.ok(max>=60);
  assert.ok(k>=2);
});
