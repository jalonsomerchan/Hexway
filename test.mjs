import test from "node:test";
import assert from "node:assert/strict";
import { generate, near, dist, id, xy, pick } from "./world.ts";
import { build, plan, route, signal, limit, defaults } from "./roads.ts";
import { Sim } from "./sim.ts";
const w = generate(0, 128),
  start = w.cities[0].i,
  end = w.cities[2].i,
  p = plan(w, start, end, 5),
  net = build(w, {}, p, 5).next;
test("geometría", () => {
  for (let a of near(start)) {
    assert.equal(dist(start, a), 1);
    assert.equal(pick(...xy(a), 128), a);
    assert.ok(near(a).includes(start));
  }
});
test("semillas y accesibilidad", () => {
  for (let k = 0; k < 60; k++) {
    let a = generate(k, [128, 192, 256][k % 3]),
      open = [a.cities[0].i],
      seen = new Set(open);
    for (let i of open)
      for (let j of near(i))
        if (
          j >= 0 &&
          j % 512 < a.n &&
          j < 512 * a.n &&
          a.t[j] !== 7 &&
          !seen.has(j)
        ) {
          seen.add(j);
          open.push(j);
        }
    for (let b of a.cities) {
      assert.ok(seen.has(b.i));
      for (let c of a.cities) if (b !== c) assert.ok(dist(b.i, c.i) >= 20);
    }
  }
});
test("conexiones y restricciones", () => {
  let n = build(w, {}, p, 1).next;
  assert.deepEqual(route(n, start, end, 0), p);
  assert.deepEqual(route(n, end, start, 0), []);
  n[start][0].mask = 32;
  assert.deepEqual(route(n, start, end, 0), []);
  assert.deepEqual(route(n, start, end, 5), []);
});
test("coste, curvas y fases", () => {
  let a = id(60, 51),
    e = { ...defaults(5), ground: 0, rule: 3, to: a + 1 };
  assert.equal(build(w, {}, [a, a + 1], 5).total, 200);
  assert.deepEqual(
    [0, 1, 2].map((k) => limit(e, 0, k)),
    [90, 60, 30],
  );
  for (let t = 0; t < 45; t++)
    assert.ok(
      near(a)
        .slice(0, 3)
        .filter((to) => signal({ ...e, to }, a, t)).length <= 1,
    );
});
test("sin cruce entre niveles", () => {
  let a = id(60, 51),
    b = build(w, {}, [a - 1, a, a + 1], 5),
    n = build(w, b.next, [a - 512, a, a + 512], 13).next;
  assert.deepEqual(route(n, a - 1, a + 512, 0), []);
});
test("tráfico y corte", () => {
  let s = new Sim(w, net, false);
  for (let i = 0; i < 2400; i++) s.step();
  assert.ok(s.state.done > 0);
  assert.equal(
    s.state.cars.length,
    new Set(s.state.cars.map((a) => a.id)).size,
  );
  let cash = s.state.cash;
  s.edit({}, 0);
  assert.equal(s.state.cars.length, 0);
  for (let i = 0; i < 200; i++) s.step();
  assert.equal(s.state.cash, cash);
});
test("señal de stop, ceda y prioridad normal", () => {
  let a = id(60, 51),
    p = [a, a + 1, a + 2],
    durations = [];
  for (let rule of [0, 2, 1]) {
    let n = build(w, {}, p, 5).next;
    n[a + 1].find((e) => e.to === a + 2).rule = rule;
    let s = new Sim(w, n, true);
    s.state.cars.push({
      id: 1,
      p,
      k: 0,
      x: 0,
      s: 0,
      v: 0,
      l: 0,
      wait: 0,
      born: 0,
    });
    for (let i = 0; i < 200 && !s.state.done; i++) s.step(0);
    assert.equal(s.state.done, 1);
    durations.push(s.state.seconds);
  }
  assert.ok(durations[0] < durations[1] && durations[1] < durations[2]);
});
test("un giro bloqueado impide la ruta", () => {
  let a = id(60, 51),
    n = build(w, {}, [a, a + 1, a + 2], 5).next;
  n[a + 1].find((e) => e.to === a).ban = 1;
  assert.deepEqual(route(n, a, a + 2, 0), []);
});
import { chooseCrossing, duration } from "./crossings.ts";
test("peatones en aceras y vías peatonales, nunca longitudinalmente en la calzada", () => {
  for (let type of [0, 2, 5, 6, 8, 24]) {
    const n = build(w, {}, [start, start + 1], type).next;
    assert.equal(
      route(n, start, start + 1, 5).length,
      [0, 2, 8].includes(type) ? 2 : 0,
    );
  }
  const s = new Sim(w, net, true);
  s.state.cars.push({
    id: 42,
    p,
    k: 0,
    x: 0,
    s: 0,
    v: 5,
    l: 0,
    wait: 0,
    born: 0,
  });
  assert.equal(new Sim(w, net, true, s.state).state.cars.length, 0);
});
test("cruce central, preferencia del paso y espera hasta que termina el cruce", () => {
  const n = build(w, {}, [start, start + 1], 5).next;
  const q = chooseCrossing(n, w, start, 2, 0);
  assert.equal(q.at, 0.5);
  n[start][0].cross = true;
  assert.equal(chooseCrossing(n, w, start, 2, 0).at, 11 / 32);
  const s = new Sim(w, n, true);
  s.state.crossings.push(q);
  const car = {
    id: 1,
    p: [start, start + 1],
    k: 0,
    x: 0,
    s: 85,
    v: 0,
    l: 0,
    wait: 0,
    born: 0,
  };
  s.state.cars.push(car);
  for (let i = 0; i < duration / 0.05 - 1; i++) s.step(0);
  assert.ok(car.x < 0.5);
  for (let i = 0; i < 60; i++) s.step(0);
  assert.equal(s.state.done, 1);
});
import { command, reversible, operations, metric } from "./operations.ts";
import { canPass, problem, ring, updatePair, key, pair } from "./mobility.ts";
import { migrate } from "./migration.ts";
import { cfg } from "./config.ts";
const a = start,
  b = a + 1,
  d = b + 1,
  h = a + 513;
const car = (p, id = 1, v = 0, x = 0) => ({
  id,
  p,
  k: 0,
  x,
  s: 0,
  v,
  l: 0,
  wait: 0,
  born: 0,
});
const advance = (s, n) => {
  for (let k = 0; k < n; k++) s.step(0);
};
test("1+1, 2+1, 2+2, costes y autovía", () => {
  const n = build(w, {}, [a, b], 5).next;
  for (const [x, y] of [
    [1, 1],
    [2, 1],
    [2, 2],
  ]) {
    const u = updatePair(n, [[a, b]], { lanes: x }, { lanes: y });
    assert.equal(u.next[a][0].lanes, x);
    assert.equal(u.next[b][0].lanes, y);
    assert.equal(u.total, cfg.extra * (x + y - 2));
  }
  const m = build(w, {}, [a, b, d], 6).next;
  assert.equal(m[a][0].lanes, 2);
  assert.ok(m[a][0].median);
  assert.equal(problem(m), "");
  assert.ok(problem(build(w, m, [b, h], 5).next));
  assert.equal(problem(build(w, m, [b, h], 15).next), "");
  m[b][0].cross = true;
  assert.ok(problem(m));
});
test("adelantamiento seguro y causas de prohibición", () => {
  let n = build(w, {}, [a, b, d], 5).next,
    e = n[a][0];
  assert.equal(canPass(e, 0, 2, false, false), false);
  e.passing = true;
  for (const args of [
    [2, 2, false, false],
    [0, 3, false, false],
    [0, 2, true, false],
    [0, 2, false, true],
  ])
    assert.equal(canPass(e, ...args), false);
  e.rule = 1;
  assert.equal(canPass(e, 0, 2, false, false), false);
  e.rule = 0;
  const s = new Sim(w, n, true);
  s.state.cars.push(car([a, b, d]), car([a, b, d], 2, 4, 0.4));
  advance(s, 1);
  assert.equal(s.state.cars[0].l, -2);
  advance(s, 250);
  assert.equal(s.state.done, 2);
});
test("rotonda con dos carriles, selección y salida", () => {
  const n = build(w, {}, [a, b, d], 5).next,
    r = ring(n, b, 2, 2);
  assert.equal(r.total, cfg.price[14] + cfg.ringLane + cfg.ringSize);
  const s = new Sim(w, r.next, true);
  s.state.cars.push(car([a, b, d]), car([d, b, a], 2));
  advance(s, 36);
  assert.equal(s.state.cars.filter((a) => a.arc !== undefined).length, 1);
  advance(s, 400);
  assert.equal(s.state.done, 2);
});
test("acceso a autovía por rampas unidireccionales", () => {
  let n = build(w, {}, [a, b], 15).next;
  n = build(w, n, [b, d], 6).next;
  n = build(w, n, [d, d + 1], 15).next;
  assert.equal(problem(n), "");
  assert.deepEqual(route(n, a, d + 1, 0), [a, b, d, d + 1]);
  assert.equal(route(n, d + 1, a, 0).length, 0);
  const s = new Sim(w, n, true);
  s.state.cars.push(car([a, b, d, d + 1]));
  advance(s, 100);
  assert.equal(s.state.ops.servedRamp, 1);
});
test("reversible espera a que se vacíe", () => {
  const e = build(w, {}, [a, b], 5).next[a][0],
    o = operations();
  assert.ok(reversible(o, a, e, 20, false));
  assert.equal(reversible(o, a, e, 32, true), false);
  reversible(o, a, e, 40, true);
  assert.equal(o.directions[pair(a, b)].owner, a);
  reversible(o, a, e, 42, false);
  assert.equal(o.directions[pair(a, b)].owner, b);
});
test("cierre, desvío, plazo sin asistencia y reapertura", () => {
  const n = build(w, build(w, {}, [a, b, d], 5).next, [a, h, b], 5).next;
  const s = new Sim({ ...w, cities: [] }, n, true);
  s.state.cars.push(car([a, b, d]));
  command(s, { action: "incident", value: 2, i: a, j: b });
  assert.deepEqual(s.state.cars[0].p, [a, h, b, d]);
  assert.deepEqual(s.path(a, d, 0), [a, h, b, d]);
  advance(s, 1600);
  assert.equal(s.state.ops.incidents.length, 0);
  assert.deepEqual(s.path(a, d, 0), [a, b, d]);
});
test("servicios de emergencia y resolución anticipada", () => {
  const n = build(w, {}, [a, b, d], 5).next,
    s = new Sim(w, n, true);
  command(s, { action: "incident", value: 2, i: b, j: d });
  assert.equal(s.state.ops.dispatch.length, 2);
  assert.ok(s.state.ops.dispatch.every(a=>a.v!==8));
  command(s,{action:"incidentTow",incidentId:s.state.ops.incidents[0].id,value:0});
  assert.equal(s.state.ops.dispatch.length,3);
  advance(s, 160);
  assert.equal(s.state.done, 0);
  assert.ok(s.state.ops.incidents[0].end < cfg.major);
  assert.ok(s.state.ops.incidents[0].arrived.includes(8));
});
test("restricciones, excepciones y paneles", () => {
  const n = build(w, build(w, {}, [a, b, d], 5).next, [a, h, b], 5).next,
    e = n[a].find((e) => e.to === b);
  e.zone = 0;
  e.delivery = true;
  assert.deepEqual(route(n, a, d, 0), [a, h, b, d]);
  assert.deepEqual(route(n, a, d, 1), [a, b, d]);
  e.zone = 63;
  e.panel = 2;
  assert.deepEqual(route(n, a, d, 0), [a, h, b, d]);
});
test("reparación, coste y migración persistente", () => {
  const n = build(w, {}, [a, b], 5).next,
    s = new Sim(w, n, false);
  metric(s.state.ops, a, b, 0).wear = 70;
  command(s, { action: "work", value: 2, i: a, j: b });
  assert.equal(s.state.cash, cfg.budget - 2 * cfg.repair);
  advance(s, 380);
  assert.ok(s.state.ops.stats[key(a, b)].wear < 1);
  const old = { version: 1, state: s.state, net: n };
  n[a][0].type = 6;
  n[a][0].lanes = 3;
  const migrated = migrate(old);
  assert.equal(migrated.net[a][0].lanes, 2);
  migrated.net[a][0].panel = 2;
  assert.deepEqual(migrate(structuredClone(migrated)), migrated);
});
test("lluvia y niebla reducen velocidad real", () => {
  const n = build(w, {}, [a, b, d], 5).next;
  let speeds = [0, 1, 2].map((value) => {
    let s = new Sim(w, n, true);
    command(s, { action: "weather", value });
    s.state.cars.push({ ...car([a, b, d]), s: 85 });
    advance(s, 6);
    return s.state.cars[0].s;
  });
  assert.ok(speeds[0] > speeds[1] && speeds[1] > speeds[2]);
});
test("el carril cerrado retiene vehículos y los libera al despejarse", () => {
  const n = build(w, {}, [a, b, d], 5).next,
    s = new Sim({ ...w, cities: [] }, n, true);
  s.state.cars.push({ ...car([a, b, d]), x: 0.2 });
  command(s, { action: "incident", value: 1, i: a, j: b });
  advance(s, 100);
  assert.equal(s.state.done, 0);
  assert.equal(s.state.cars[0].s, 0);
  command(s, { action: "clear", value: 0, i: a, j: b });
  advance(s, 100);
  assert.equal(s.state.done, 1);
});
test("un accidente leve en 2+2 permite cambiar al carril libre", () => {
  const n = build(w, {}, [a, b, d], 3).next,
    s = new Sim({ ...w, cities: [] }, n, true);
  s.state.cars.push({ ...car([a, b, d]), x: 0.2 });
  command(s, { action: "incident", value: 1, i: a, j: b });
  advance(s, 1);
  assert.equal(s.state.cars[0].l, 1);
  advance(s, 160);
  assert.equal(s.state.done, 1);
});
test("panel automático disuade de tomar un ramal congestionado", () => {
  const n = build(w, build(w, {}, [a, b, d], 5).next, [a, h, b], 5).next;
  n[a].find((e) => e.to === b).panel = 1;
  assert.deepEqual(route(n, a, d, 0, { [key(a, b)]: 4 }), [a, h, b, d]);
});
test("límites de carril y exclusiones individuales", () => {
  const n = build(w, {}, [a, b, d], 3).next,
    e = n[a][0];
  e.allowed = [0, 63];
  e.limits = [60, 20];
  const s = new Sim(w, n, true);
  s.state.cars.push({ ...car([a, b, d]), l: 1 });
  advance(s, 20);
  assert.equal(s.state.cars[0].s, 20);
  e.allowed = [0, 0];
  assert.deepEqual(route(n, a, d, 0), []);
});
test("mantenimiento automático se programa y se cobra una vez", () => {
  const n = build(w, {}, [a, b], 5).next,
    s = new Sim(w, n, false);
  s.state.ops.autoRepair = true;
  metric(s.state.ops, a, b, 0).wear = 80;
  advance(s, 90);
  assert.equal(s.state.ops.incidents.length, 1);
  assert.equal(s.state.ops.incidents[0].start, 60);
  assert.equal(s.state.cash, cfg.budget - cfg.repair);
  advance(s, 1600);
  assert.equal(s.state.ops.incidents.length, 0);
  assert.ok(s.state.ops.stats[key(a, b)].wear < 1);
});
test("meteorología automática reproducible al restaurar la partida", () => {
  const s = new Sim(w, net, true);
  s.state.time = 104;
  const copy = new Sim(w, net, true, structuredClone(s.state));
  advance(s, 50);
  advance(copy, 50);
  assert.ok(s.state.ops.weather);
  assert.equal(copy.state.ops.weather, s.state.ops.weather);
});
