import test from "node:test";
import assert from "node:assert/strict";
import { Sim, initial } from "./sim.ts";
import { generate, dist, cityRadius, id } from "./world.ts";
import { build, plan, buildCityRoad, planCityRoad } from "./roads.ts";
import { regionalTick, addFacility, refreshFacilities } from "./region.ts";
import {
  cityDevelopment,
  developmentKinds,
  siteTrip,
  siteWeight,
  recordRegionalTrip,
  checkConnectionMissions,
  projectRewards,
  applyCityGrowth,
} from "./development.ts";
import { migrate } from "./migration.ts";

test("new districts follow genuine population growth and never appear on roads or overlap cities", () => {
  const w = generate(14, 128),
    s = new Sim(w, {}, true);
  s.state.region.nextFacility = Infinity;
  regionalTick(s, 0.05);
  const city = w.cities[0],
    base = city.pop;
  s.state.time = 30;
  regionalTick(s, 0.05);
  assert.equal(
    s.state.region.facilities.filter(
      (f) => f.kind === developmentKinds.hospital,
    ).length,
    1,
  );
  assert.equal(
    s.state.region.facilities.filter(
      (f) => f.kind === developmentKinds.neighborhood,
    ).length,
    0,
  );
  city.pop = Math.ceil(base * 1.05);
  s.state.time = 60;
  regionalTick(s, 0.05);
  city.pop = Math.ceil(base * 1.11);
  s.state.time = 90;
  regionalTick(s, 0.05);
  const sites = s.state.region.facilities;
  const n = sites.find((f) => f.kind === developmentKinds.neighborhood);
  const p = sites.find((f) => f.kind === developmentKinds.industry);
  assert.ok(n && p);
  assert.equal(n.city, city.i);
  assert.equal(p.city, city.i);
  assert.ok(dist(n.i, city.i) <= 10 && dist(p.i, city.i) > cityRadius(city) && dist(p.i,city.i)<=cityRadius(city)+7);
  assert.ok(n.i !== p.i && n.i !== city.i && p.i !== city.i);
  assert.ok(
    sites.every(
      (f) =>
        !s.net[f.i] &&
        w.t[f.i] <= 2 &&
        w.cities.every((c) => dist(c.i, f.i) >= 4),
    ),
  );
  s.state.time = 102;
  regionalTick(s, 0.05);
  // Scheduled industrial development adds a different city even when it has
  // not grown yet; the original capital's existing industry is not duplicated.
  assert.equal(sites.filter((f) => f.kind >= 3).length, 4);
  assert.equal(sites.filter(f=>f.kind===developmentKinds.industry&&f.city===city.i).length,1);
  assert.ok(siteWeight(n, 20, 60) > siteWeight(n, 0, 60));
});

test("districts and hospital originate real car, freight and return journeys after legal connection", () => {
  const w = generate(0, 128),
    state = initial(),
    city = w.cities[0];
  const r = state.region;
  const n = addFacility(w, {}, r, 0, 3, city.i);
  const p = addFacility(w, {}, r, 0, 4, city.i);
  const h = addFacility(w, {}, r, 0, 5, city.i);
  assert.ok(n && p && h);
  r.development.hospital = h.i;
  r.nextFacility = Infinity;
  const s = new Sim(w, {}, true, state);
  refreshFacilities(s);
  assert.ok([n, p, h].every((f) => !f.connected));
  let net = {};
  for (const f of [n, p, h])
    net = build(w, net, plan(w, city.i, f.i, 5), 5).next;
  s.edit(net, 0);
  assert.ok([n, p, h].every((f) => f.connected));
  assert.equal(siteTrip(n, w, 37, 0, 60).origin, n.i);
  assert.equal(siteTrip(p, w, 37, 0, 60).v, 2);
  assert.equal(siteTrip(h, w, 37, 0, 60).v, 0);
  for (let k = 0; k < 5000; k++) s.step(1);
  assert.ok(
    n.visits > 0 && p.visits > 0 && h.visits > 0,
    JSON.stringify([n.visits, p.visits, h.visits]),
  );
  const flows = r.flows;
  assert.ok(Object.keys(flows).some((k) => k.startsWith(n.i + "-")));
  assert.ok(Object.keys(flows).some((k) => k.endsWith("-" + n.i)));
  assert.ok(Object.keys(flows).some((k) => k.endsWith("-" + p.i)));
  assert.ok(Object.keys(flows).some((k) => k.startsWith(p.i + "-")));
  assert.ok(Object.keys(flows).some((k) => k.endsWith("-" + h.i)));
  assert.ok(Object.keys(flows).some((k) => k.startsWith(h.i + "-")));
  assert.equal(state.region.development.grants, 0);
  s.edit({}, 0);
  assert.ok([n, p, h].every((f) => !f.connected));
});

test("hospital and connectivity grants require live legal links and completed visits; pay once", () => {
  const w = generate(0, 128),
    s = new Sim(w, {}, false),
    r = s.state.region;
  r.facilities = [0, 1, 3, 5].map((kind, i) => ({
    i: 1000 + i,
    kind,
    name: "Test",
    created: 0,
    connected: false,
    city: w.cities[0].i,
    visits: kind === 5 ? 6 : 3,
  }));
  r.development.hospital = 1003;
  const cash = s.state.cash;
  checkConnectionMissions(s);
  assert.equal(s.state.cash, cash);
  r.facilities.forEach((f) => (f.connected = true));
  checkConnectionMissions(s);
  assert.equal(
    s.state.cash,
    cash + projectRewards.connection + projectRewards.hospital,
  );
  const earned = s.state.earned;
  checkConnectionMissions(s);
  assert.equal(s.state.earned, earned);
});

test("traffic funding measures same completed trip samples and does not reward repeated payout or pre-existing cars", () => {
  const w = generate(0, 128),
    s = new Sim(w, {}, false);
  const a = w.cities[0].i,
    b = w.cities[1].i,
    c = w.cities[2].i,
    cash = s.state.cash;
  for (let k = 0; k < 12; k++) {
    s.state.time = 100 + k;
    recordRegionalTrip(s, a, b, 0, s.state.time - 20, 5);
  }
  const d = s.state.region.development;
  assert.ok(d.travel && d.congestion);
  for (let k = 0; k < 12; k++) {
    s.state.time = 200 + k;
    recordRegionalTrip(s, a, b, 0, 99, 1);
    recordRegionalTrip(s, a, c, 0, 180, 1);
    recordRegionalTrip(s, a, b, 2, 180, 1);
  }
  assert.equal(d.travel.after.n, 0);
  assert.equal(d.congestion.after.n, 0);
  for (let k = 0; k < 12; k++) {
    s.state.time = 300 + k;
    recordRegionalTrip(s, a, b, 0, s.state.time - 15, 2);
  }
  assert.equal(
    s.state.cash,
    cash + projectRewards.travel + projectRewards.congestion,
  );
  assert.equal(d.travel.won, true);
  assert.equal(d.congestion.won, true);
  recordRegionalTrip(s, a, b, 0, 300, 0);
  assert.equal(
    s.state.cash,
    cash + projectRewards.travel + projectRewards.congestion,
  );
});

test("old saves obtain development defaults without losing regional metrics", () => {
  const state = initial();
  delete state.region.development;
  state.region.servedFacilities = 4;
  const saved = migrate({ version: 2, state, net: {} });
  assert.deepEqual(saved.state.region.development, cityDevelopment());
  assert.equal(saved.state.region.servedFacilities, 4);
});


test("weekly population increases only after reciprocal real intercity service; local trips and bad routes do not count",()=>{
  const w=generate(12,128,true), [a,b,z]=w.cities;
  const n=buildCityRoad(w,{},planCityRoad(w,a.i,b.i,22),22).next;
  const sim=new Sim(w,n,false), before=w.cities.map(c=>c.pop), d=sim.state.region.development;
  assert.ok(sim.path(a.i,b.i,0).length>1 && sim.path(b.i,a.i,0).length>1);
  sim.state.localCompleted=1000;
  sim.state.served=[z.i];
  for(let k=0;k<8;k++) recordRegionalTrip(sim,a.i,b.i,0,0,0);
  assert.deepEqual(w.cities.map(c=>c.pop),before,"population does not change until the weekly boundary");
  sim.state.time=419.99;
  sim.step(0,0.02);
  assert.equal(sim.state.week,2);
  assert.ok(a.pop>before[0]&&b.pop>before[1]);
  assert.equal(z.pop,before[2]);
  assert.equal(d.growthReport[z.i].reason,"isolated");
  assert.equal(d.growthReport[a.i].reason,"growing");
  assert.ok(sim.demandFactor>1);
  assert.deepEqual(d.growthWeek,{});
  const after=a.pop;
  for(let k=0;k<8;k++) recordRegionalTrip(sim,a.i,b.i,0,0,30);
  applyCityGrowth(sim);
  assert.equal(a.pop,after);
  assert.equal(d.growthReport[a.i].reason,"congested");
  const links=Object.entries(n).flatMap(([i,es])=>es.filter(e=>+i<e.to).map(e=>[+i,e.to]));
  sim.setRoadClosures(links,true);
  for(let k=0;k<8;k++) recordRegionalTrip(sim,a.i,b.i,0,0,0);
  applyCityGrowth(sim);
  assert.equal(a.pop,after,"a closed road cannot award growth based on previous trips");
  assert.equal(d.growthReport[a.i].reason,"isolated");
  sim.setRoadClosures(links,false);
  a.pop=Math.round(d.basePopulation[a.i]*2.5);
  for(let k=0;k<8;k++) recordRegionalTrip(sim,a.i,b.i,0,0,0);
  applyCityGrowth(sim);
  assert.equal(a.pop,Math.round(d.basePopulation[a.i]*2.5));
  assert.equal(d.growthReport[a.i].reason,"limit");
});

test("industrial parks arise independently outside every urban area across map sizes, and trucks need legal access",()=>{
  for(const size of [128,192,288,480])for(const seed of [0,12,731]){
    const w=generate(seed,size,true), s=new Sim(w,{},true);
    s.state.region.nextFacility=Infinity;
    s.state.time=100;
    regionalTick(s,.05);
    const f=s.state.region.facilities.find(f=>f.kind===developmentKinds.industry);
    assert.ok(f,"industrial opportunity "+size+"/"+seed);
    assert.ok(w.t[f.i]<=2 && w.cities.every(c=>dist(c.i,f.i)>cityRadius(c)));
    assert.ok(!f.connected&&!s.net[f.i]&&siteTrip(f,w,1,100,60).v===2);
    if(size===128){
      const road=buildCityRoad(w,{},planCityRoad(w,f.city,f.i,19),19);
      assert.equal(road.error,"");
      s.edit(road.next,0);
      assert.ok(f.connected,"trucks can reach industrial destination");
      s.setRoadClosures([[f.i,road.next[f.i][0].to]],true);
      assert.equal(f.connected,false);
      s.setRoadClosures([[f.i,road.next[f.i][0].to]],false);
      assert.equal(f.connected,true);
    }
  }
});

test("bypass rewards require completed comparable trips outside a third city and keeping its access, paid once",()=>{
  const w=generate(1,128);
  const a=id(30,60), b=id(50,60), c=id(70,60);
  w.cities=[a,b,c].map((i,k)=>({i,type:0,pop:1000,name:"Test "+k}));
  for(let y=45;y<=82;y++)for(let x=22;x<=78;x++)w.t[id(x,y)]=0;
  let n=build(w,{},plan(w,a,c,2),2).next;
  const s=new Sim(w,n,false), d=s.state.region.development, cash=s.state.cash;
  const direct=s.path(a,c,0);
  assert.ok(direct.includes(b));
  for(let k=0;k<8;k++){s.state.time=100+k;recordRegionalTrip(s,a,c,0,s.state.time-110,2,direct);}
  assert.ok(d.bypass && d.bypass.city===b && !d.bypass.won);
  const before=s.state.cash;
  const points=[a,id(38,70),id(62,70),c];
  for(let i=1;i<points.length;i++)n=build(w,n,plan(w,points[i-1],points[i],22),22).next;
  s.edit(n,0);
  assert.equal(s.state.cash,before,"drawing a road earns nothing");
  let alt=s.path(a,c,0);
  if(alt.some(i=>s.urbanOwner.get(i)===b)){
    s.setRoadClosures([[b,b+1]],true);
    alt=s.path(a,c,0);
  }
  assert.ok(alt.length>1&&!alt.some(i=>s.urbanOwner.get(i)===b),"real legal route runs outside");
  assert.ok(s.path(a,b,0).length>1&&s.path(b,a,0).length>1);
  // Old cars, another pair or another mode cannot fulfil the measured target.
  recordRegionalTrip(s,a,c,0,50,0,alt);
  recordRegionalTrip(s,a,c,2,200,0,alt);
  assert.equal(d.bypass.after.n,0);
  for(let k=0;k<8;k++){s.state.time=400+k;recordRegionalTrip(s,a,c,0,s.state.time-100,1,alt);}
  assert.equal(d.bypass.won,true);
  assert.deepEqual(d.bypassRewards,[b]);
  assert.equal(s.state.cash,cash+950);
  for(let k=0;k<16;k++){s.state.time+=1;recordRegionalTrip(s,a,c,0,s.state.time-100,0,alt);}
  assert.equal(s.state.cash,cash+950,"no repeated payout");
});
