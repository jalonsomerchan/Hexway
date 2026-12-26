import test from "node:test";
import assert from "node:assert/strict";
import { generate, dist, id } from "./world.ts";
import { build, plan, signal, defaults, route } from "./roads.ts";
import { Sim, initial } from "./sim.ts";
import {
  regional,
  addFacility,
  refreshFacilities,
  demandForCity,
  prepareScenario,
  comparison,
} from "./region.ts";
import { migrate } from "./migration.ts";
import { metric } from "./operations.ts";
import { editBatch } from "./batch.ts";
test("instalaciones reproducibles y lejos de centros y recursos no edificables", () => {
  const w = generate(12, 128),
    r = regional(),
    q = regional();
  const a = addFacility(w, {}, r, 45),
    b = addFacility(w, {}, q, 45);
  assert.deepEqual(a, b);
  assert.ok(a);
  assert.ok(w.t[a.i] <= 2);
  assert.ok(w.cities.every((c) => dist(c.i, a.i) >= 4));
  assert.equal(a.connected, false);
});
test("un centro conectado genera visitas, reparto de mercancías y retorno real", () => {
  const w = generate(0, 128),
    state = initial(),
    f = addFacility(w, {}, state.region, 0, 2);
  assert.ok(f);
  const s = new Sim(w, {}, false, state);
  refreshFacilities(s);
  assert.equal(f.connected, false);
  const p = plan(w, f.city, f.i, 5),
    n = build(w, {}, p, 5).next;
  s.edit(n, 0);
  assert.equal(f.connected, true);
  for (let k = 0; k < 2000; k++) s.step(1);
  assert.ok(f.visits > 0);
  assert.ok(state.region.deliveries > 0);
  assert.ok(
    Object.keys(state.region.flows).some((k) => k.startsWith(f.i + "-")),
  );
  s.edit({}, 0);
  assert.equal(f.connected, false);
});
test("peajes cobran al cruzar y no al entrar en la carretera", () => {
  const w = generate(0, 128),
    a = w.cities[0].i,
    b = a + 1,
    n = build(w, {}, [a, b], 5).next;
  n[a][0].toll = 5;
  const s = new Sim(w, n, false);
  const car = {
    id: 1,
    p: [a, b],
    k: 0,
    x: 0,
    s: 80,
    v: 0,
    l: 0,
    wait: 0,
    born: 0,
  };
  s.state.cars.push(car);
  for (let k = 0; k < 30; k++) s.step(0);
  assert.equal(s.state.region.tollIncome, 0);
  for (let k = 0; k < 200; k++) s.step(0);
  assert.equal(s.state.region.tollIncome, 5);
  assert.equal(s.state.region.tollTrips, 1);
  assert.equal(s.state.done, 1);
});
test("semaforización adaptativa no da verde a dos ejes y favorece la demanda", () => {
  const a = id(20, 20),
    es = [a + 1, a + 512, a + 511].map((to) => ({
      ...defaults(5),
      to,
      rule: 3,
      ground: 0,
      paid: 0,
    }));
  const net = { [a]: es },
    load = { [es[0].to + "-" + a]: 10 };
  const counts = [0, 0, 0];
  for (let t = 0; t < 18; t += 0.1) {
    const open = es.map((e) => signal(e, a, t, net, load));
    assert.ok(open.filter(Boolean).length <= 1);
    open.forEach((v, k) => {
      if (v) counts[k]++;
    });
  }
  assert.ok(counts[0] > counts[1]);
  assert.ok(counts[1] > 0 && counts[2] > 0);
});
test("horas punta diferenciadas y escenarios con red/presupuesto", () => {
  assert.ok(demandForCity(2, 7 * 2.5) > demandForCity(2, 23 * 2.5));
  const w = generate(0, 128),
    s = prepareScenario(w, 1),
    t = prepareScenario(w, 2);
  assert.ok(Object.keys(s.net).length > 0);
  assert.ok(t.region.facilities.some((f) => f.kind === 2));
  assert.equal(prepareScenario(w, 3).cash, 6500);
});
test("migración y comparación sin cambiar la partida anterior", () => {
  const w = generate(0, 128),
    s = initial();
  delete s.region;
  const a = w.cities[0].i,
    n = build(w, {}, [a, a + 1], 5).next;
  delete n[a][0].toll;
  const save = migrate({ version: 2, state: s, net: n });
  assert.equal(save.state.region.facilities.length, 0);
  assert.equal(n[a][0].toll, 0);
  const m = comparison(
    { time: 0, done: 10, seconds: 100, delay: 5, miss: 2 },
    { time: 2, done: 20, seconds: 180, delay: 9, miss: 3 },
  );
  assert.equal(m.seconds, 8);
  assert.equal(m.trips, 10);
});
test("demoler y reconstruir reinicia desgaste; mejoría adapta límites del tipo", () => {
  const w = generate(0, 128),
    a = w.cities[0].i,
    b = a + 1,
    n = build(w, {}, [a, b], 0).next,
    s = new Sim(w, n, true);
  metric(s.state.ops, a, b, 0).wear = 90;
  s.edit({}, 0, [a, b]);
  s.edit(n, 0, [a, b]);
  assert.equal(s.state.ops.stats[a + "-" + b], undefined);
  const result = editBatch(n, [[a, b]], 0, 8, 1);
  assert.equal(result.next[a][0].speed, 60);
  assert.equal(result.next[a][0].parking, false);
});

import { settle } from "./economy.ts";
test("los desbloqueos cuentan objetivos, no el número de la semana", () => {
  const w = generate(0, 128),
    s = initial();
  s.week = 3;
  s.weekly = s.target;
  settle(s, w, false, 0);
  assert.equal(s.region.tier, 1);
  settle(s, w, false, 0);
  assert.equal(s.region.tier, 1);
  s.week++;
  settle(s, w, false, 0);
  assert.equal(s.region.tier, 2);
});
