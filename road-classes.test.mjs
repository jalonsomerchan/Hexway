import test from "node:test";
import assert from "node:assert/strict";
import { cfg, names } from "./config.ts";
import {
  roadProfiles,
  roadProfile,
  directionalTraffic,
  recentVolume,
  roadSafetyGrade,
} from "./road-classes.ts";
import { build, defaults, limit, upkeep, route } from "./roads.ts";
import { generate, id, near } from "./world.ts";
import { Sim } from "./sim.ts";
import { record, sample, tick } from "./operations.ts";
import { riskFactor, observations, targetSpeed, audit } from "./safety.ts";
import { problem } from "./mobility.ts";
import { migrate } from "./migration.ts";
const p = Array.from({ length: 16 }, (_, k) => id(40, 40) + k);
const w = generate(12, 128);
w.t.fill(0);
w.cities = [];
const edge = (type) => ({
  ...defaults(type),
  ground: 0,
  paid: cfg.price[type],
  to: p[1],
});
const car = (id, v = 0, k = 0) => ({
  id,
  v,
  p,
  k,
  x: 0.5,
  s: 35,
  l: 0,
  wait: 0,
  born: 0,
});
test("todos los tipos conservan ID y tienen perfil de seguridad; las nuevas clases son distintas", () => {
  assert.equal(names.length, 26);
  assert.equal(names.length, cfg.lanes.length);
  assert.equal(names.length, cfg.speed.length);
  assert.equal(names.length, cfg.price.length);
  assert.equal(Object.keys(roadProfiles).length, names.length);
  assert.deepEqual(names.slice(19), [
    "Secundaria",
    "Tierra",
    "Cemento",
    "Nacional",
    "Vía rápida",
    "Autopista",
    "Peatonal",
  ]);
  assert.deepEqual(cfg.lanes.slice(19), [1, 1, 1, 1, 2, 2, 1]);
  assert.deepEqual(cfg.speed.slice(19), [70, 35, 45, 90, 100, 120, 30]);
  assert.equal(roadSafetyGrade(20), "Baja");
  assert.equal(roadSafetyGrade(23), "Muy alta");
  assert.equal(defaults(6).lanes, 2);
  assert.ok(!defaults(6).access);
  assert.equal(defaults(23).lanes, 2);
  assert.ok(!defaults(23).access);
  assert.ok(problem({ [p[0]]: [{ ...edge(20), lanes: 2 }] }));
});
test("pendientes, lluvia, costes y firme diferencian tierra, cemento y nacional", () => {
  assert.ok(cfg.price[20] < cfg.price[19] && cfg.price[19] < cfg.price[22]);
  assert.ok(roadProfile(20).wear > roadProfile(21).wear);
  const dirt = { ...edge(20), ground: 2 },
    concrete = { ...edge(21), ground: 2 };
  assert.ok(
    limit(dirt, 0) / limit(edge(20), 0) <
      limit(concrete, 0) / limit(edge(21), 0),
  );
  const a = car(1);
  assert.ok(targetSpeed(a, dirt, 1) < targetSpeed(a, dirt, 0));
  assert.ok(
    upkeep({ 0: [{ ...dirt, paid: 1000 }] }) >
      upkeep({ 0: [{ ...concrete, paid: 1000 }] }),
  );
});
test("el riesgo por vehículo crece no linealmente solo al superar capacidad y mejora con más carriles", () => {
  const sec = edge(19),
    nat = edge(22),
    express = edge(23);
  const r = (e, load, volume) =>
    riskFactor(e, 45, false, 0, 0, 0, 1, false, 0, 0, load, volume);
  assert.equal(directionalTraffic(sec, 1, 20).penalty, 1);
  assert.ok(r(sec, 1, 20) < 1);
  assert.ok(r(sec, 2, 70) > r(sec, 1, 20));
  assert.ok(r(sec, 3, 150) - r(sec, 2, 70) > r(sec, 2, 70) - r(sec, 1, 20));
  assert.ok(r(sec, 3, 150) > r(nat, 3, 150));
  assert.ok(r(nat, 3, 150) > r(express, 3, 150));
  assert.ok(r({ ...sec, lanes: 2 }, 3, 150) < r(sec, 3, 150));
  // Throughput alone can reveal worsening safety even when the instantaneous load is light.
  assert.ok(r(sec, 1, 150) > r(sec, 1, 20));
});
test("el simulador mide pasos recientes por sentido, desgaste y vuelca saturación al inspector", () => {
  const n = build(w, {}, p, 19).next,
    s = new Sim(w, n, true);
  for (let t = 1; t <= 15; t++) {
    s.state.time = t;
    s.load = { [p[0] + "-" + p[1]]: 2 };
    for (let k = 0; k < 2; k++) record(s.state.ops, car(k + 1), t, n[p[0]][0]);
    s.state.cars = [car(1), { ...car(2), x: 0.9 }];
    sample(s);
  }
  const m = s.state.ops.stats[p[0] + "-" + p[1]];
  assert.ok(m.flowRate > 1.5);
  assert.ok(recentVolume(m.flowRate) > 90);
  assert.ok(!s.state.ops.stats[p[1] + "-" + p[0]]?.flowRate);
  assert.ok(audit(w, n, p[0], n[p[0]][0], m, 0, false).traffic.ratio > 1.5);
  assert.ok(observations(m).risk > 0);
  const old = structuredClone({ version: 2, net: n, state: s.state });
  delete old.state.ops.stats[p[0] + "-" + p[1]].flowRate;
  const migrated = migrate(old);
  assert.equal(migrated.state.ops.stats[p[0] + "-" + p[1]].flowRate, 0);
  assert.equal(migrated.net[p[0]][0].type, 19);
  for (let t = 16; t < 60; t++) {
    s.state.time = t;
    s.state.cars = [];
    s.load = {};
    sample(s);
  }
  assert.ok(m.flowRate < 0.02);
});
test("comparativa semilla igual, exposición idéntica: secundaria saturada vs secundaria ligera y nacional", () => {
  function simulate(type, crowded) {
    let risk = 0,
      exposure = 0,
      accidents = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const world = { ...w, seed },
        net = build(world, {}, p, type).next;
      const sim = new Sim(world, net, false);
      sim.state.ops.weatherMode = 0;
      for (let t = 1; t <= 420; t++) {
        sim.state.time = t;
        tick(sim);
        sim.state.cars = Array.from({ length: 12 }, (_, k) => ({
          ...car(k + 1, 0, crowded ? Math.floor(k / 3) : k),
          x: crowded ? 0.16 + (k % 3) * 0.33 : 0.5,
        }));
        sim.load = {};
        for (const a of sim.state.cars) {
          const key = p[a.k] + "-" + p[a.k + 1];
          sim.load[key] = (sim.load[key] ?? 0) + 1;
          // Recorded flow occurs once every 3 s per vehicle; therefore identical total passages across regimes.
          if (t % 3 === 0)
            record(
              sim.state.ops,
              a,
              t,
              net[p[a.k]].find((e) => e.to === p[a.k + 1]),
            );
        }
        sample(sim);
      }
      risk += Object.values(sim.state.ops.stats).reduce(
        (a, m) => a + (m.riskTotal ?? 0),
        0,
      );
      exposure += sim.state.ops.safety.exposure;
      accidents += sim.state.ops.safety.accidents;
    }
    return { risk: risk / exposure, exposure, accidents };
  }
  const low = simulate(19, false),
    crowded = simulate(19, true),
    national = simulate(22, true);
  console.log({ low, crowded, national });
  assert.equal(low.exposure, crowded.exposure);
  assert.equal(crowded.exposure, national.exposure);
  assert.ok(crowded.risk > low.risk * 1.6);
  assert.ok(crowded.risk > national.risk * 1.6);
  assert.ok(crowded.accidents > low.accidents);
  assert.ok(crowded.accidents > national.accidents);
});
test("la variante de alta capacidad atrae rutas cuando se satura alternativa secundaria", () => {
  const a = p[0],
    b = p[1],
    j = near(a)[1];
  let net = build(w, {}, [a, b], 19).next;
  net = build(w, net, [a, j, b], 22).next;
  // Direct secondary is shorter at free flow; overloaded demand triggers alternative.
  assert.deepEqual(route(net, a, b, 0), [a, b]);
  assert.deepEqual(route(net, a, b, 0, { [a + "-" + b]: 5 }), [a, j, b]);
});

test("wear accumulates by actual traffic; trucks are four times worse, and road condition changes routing, speed and risk", async()=>{
  const {record,metric,sample,command}=await import("./operations.ts");
  const {wearSpeedFactor}=await import("./road-classes.ts");
  const {riskFactor}=await import("./safety.ts");
  const {generate,id,near}=await import("./world.ts");
  const {build,route}=await import("./roads.ts");
  const {Sim}=await import("./sim.ts");
  const w=generate(1,128), a=id(60,60), b=a+1, c=near(b)[1];
  w.cities=[];
  const d=near(a).find(i=>i!==b&&near(c).includes(i));
  for(const i of [a,b,c,d])w.t[i]=0;
  let n=build(w,{},[a,b,c],22).next;
  n=build(w,n,[a,d,c],22).next;
  const s=new Sim(w,n,false);
  const car=(v,p=[a,b])=>({id:42,p,k:0,x:0,s:60,v,l:0,wait:0,born:0});
  for(let k=0;k<100;k++){record(s.state.ops,car(0),0,n[a][0]);record(s.state.ops,car(2,[b,c]),0,n[b].find(e=>e.to===c));}
  const aWear=metric(s.state.ops,a,b,0).wear,bWear=metric(s.state.ops,b,c,0).wear;
  assert.ok(Math.abs(bWear/aWear-4)<1e-6);
  sample(s);assert.equal(metric(s.state.ops,a,b,0).wear,aWear);
  assert.ok(wearSpeedFactor(80)<wearSpeedFactor(0));
  const edge=n[a].find(e=>e.to===b);
  assert.ok(riskFactor(edge,40,false,0,80,0,1,false)>riskFactor(edge,40,false,0,0,0,1,false));
  metric(s.state.ops,a,b,0).wear=100;metric(s.state.ops,b,c,0).wear=100;
  const rerouted=route(n,a,c,0,{},-1,{},0,s.state.ops.stats);
  assert.ok(rerouted.length>1&&rerouted[1]!==b,"avoid severely worn road");
  const good=new Sim(w,n,true), damaged=new Sim(w,n,true);
  metric(damaged.state.ops,a,b,0).wear=100;
  const goodCar=car(0), badCar=car(0);
  good.state.cars.push(goodCar);damaged.state.cars.push(badCar);
  for(let k=0;k<20;k++){good.step(0);damaged.step(0);}
  assert.ok(badCar.s<goodCar.s,"actual driving slows on degraded pavement");
  const before=s.state.cash;
  command(s,{action:"work",i:a,j:b,value:2});
  assert.equal(s.state.cash,before-120);
  s.state.time=20;s.step(0,.01);
  assert.equal(metric(s.state.ops,a,b,s.state.time).wear,0);
});
