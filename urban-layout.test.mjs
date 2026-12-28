import test from "node:test";
import assert from "node:assert/strict";
import { initialUrbanNetwork } from "./urban.ts";
import { generate,mapPresets,dist,xy,near,id } from "./world.ts";
import { pivot,turnAngle } from "./geometry.ts";
import { generatedCorridor } from "./generated-roads.ts";
import { planCityRoad,buildCityRoad,route } from "./roads.ts";
import { urbanConstructionProblem,urbanTiles } from "./urban-zones.ts";
import { roadComponents } from "./spatial.ts";
import { problem } from "./mobility.ts";

test("nuevas ciudades con avenidas ortogonales y densidad limitada en 48 mapas",()=>{
  let total=0,orthogonal=0,capitals=0,capitalOrthogonal=0;
  for(const preset of mapPresets) for(const seed of [0,1,7,12,29,44,731,992]){
    const w=generate(seed,preset.n,true),net=initialUrbanNetwork(w),cities=roadComponents(net),urban=urbanTiles(w);
    assert.equal(problem(net),"");
    assert.equal(urbanConstructionProblem(w,{},net),"");
    assert.equal(new Set(w.cities.map(c=>cities.get(c.i))).size,w.cities.length);
    for(const c of w.cities){
      const road=net[c.i]??[],local=Object.keys(net).map(Number).filter(i=>cities.get(i)===cities.get(c.i));
      const vertical=road.some(e=>e.straightX===xy(c.i)[0]);
      const horizontal=road.some(e=>[near(c.i)[0],near(c.i)[3]].includes(e.to));
      total++;orthogonal+=Number(vertical&&horizontal);
      if(c.capital){capitals++;capitalOrthogonal+=Number(vertical&&horizontal);}
      assert.ok(local.length<= (c.capital?36:16));
      assert.ok(local.some(i=>net[i].some(e=>e.type===25)));
      assert.ok(local.some(i=>net[i].some(e=>e.cross)));
      for(const i of local)for(const e of net[i]){
        assert.ok(urban.has(i)&&urban.has(e.to));
        assert.ok(w.t[i]<=2&&w.t[e.to]<=2);
        if(e.straightX!==undefined){
          assert.equal(pivot(net,i)[0],e.straightX);
          assert.equal(pivot(net,e.to)[0],e.straightX);
          const back=net[e.to].find(f=>f.to===i);
          assert.equal(back.straightX,e.straightX);
        }
      }
    }
  }
  console.log("Orthogonal layouts",orthogonal,"/",total,"capitals",capitalOrthogonal,"/",capitals);
  assert.ok(orthogonal>=total*.95);
  assert.ok(capitalOrthogonal>=capitals*.8);
});

const bends=(net,path)=>path.slice(1,-1).reduce((sum,i,k)=>sum+Number(turnAngle(net,path[k],i,path[k+2])!==0),0);
test("los enlaces generados priorizan pocos giros sin alargar demasiado el recorrido",()=>{
  const w=generate(12,128);w.t.fill(0);w.cities=[];
  let improved=0,vertical=0;
  for(const [x,y] of [[15,18],[20,12],[12,20],[10,10],[4,24],[-6,18],[-18,14],[25,24]]){
    const a=id(60,40),b=id(60+x,40+y),p=planCityRoad(w,a,b,19),n=buildCityRoad(w,{},p,19).next;
    const g=generatedCorridor(w,{},a,b,19);
    assert.ok(g.path.length>=2);
    assert.ok(g.path.length-1<=(p.length-1)+Math.max(2,Math.floor((p.length-1)*.12)));
    assert.ok(bends(g.net,g.path)<=bends(n,p));
    if(bends(g.net,g.path)<bends(n,p))improved++;
    if(Object.values(g.net).flat().some(e=>e.straightX!==undefined))vertical++;
    assert.deepEqual(route(g.net,a,b,0),g.path);
    assert.ok(g.path.slice(1).every((i,k)=>near(g.path[k]).includes(i)));
  }
  assert.ok(improved>=4);
  console.log("Improved synthetic corridors",improved,"/8, vertical",vertical);
});
test("el generador adapta enlaces a reservas sin crear cruces ni calles ilegales",()=>{
  const w=generate(12,128);w.t.fill(0);w.cities=[];
  const a=id(45,40),b=id(65,60);
  for(let y=39;y<59;y++)for(let x=50;x<54;x++)w.t[id(x,y)]=7;
  const g=generatedCorridor(w,{},a,b,19);
  assert.ok(g.path.length>0&&g.path.every(i=>w.t[i]!==7));
  assert.equal(problem(g.net),"");
  assert.ok(route(g.net,a,b,0).length);
});
test("enlaces de escenarios reales conectados y sin cambios de terreno",()=>{
  let improved=0;
  for(const seed of [0,12,29,731,992])for(const size of [128,480]){
    const w=generate(seed,size,true),net=initialUrbanNetwork(w),a=w.cities[0],b=w.cities.slice(1).sort((a,b)=>dist(a.i,w.cities[0].i)-dist(b.i,w.cities[0].i))[0],terrain=w.t.slice();
    const baseline=planCityRoad(w,a.i,b.i,19,false,net),before=buildCityRoad(w,net,baseline,19).next;
    const g=generatedCorridor(w,net,a.i,b.i,19);
    assert.ok(g.path.length>0);
    assert.equal(urbanConstructionProblem(w,net,g.net),"");
    assert.ok(route(g.net,a.i,b.i,0).length);
    assert.deepEqual(w.t,terrain);
    assert.ok(bends(g.net,g.path)<=bends(before,baseline));
    improved+=Number(bends(g.net,g.path)<bends(before,baseline));
  }
  console.log("Improved real corridors",improved,"/10");
  assert.ok(improved>0);
});
