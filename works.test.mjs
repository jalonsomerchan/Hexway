import test from "node:test";
import assert from "node:assert/strict";
import { Sim } from "./sim.ts";
import { build, route } from "./roads.ts";
import { generate, id, near } from "./world.ts";
import { pair } from "./mobility.ts";
import { command, tick } from "./operations.ts";
import { constructionPlan, workNotices, workDetour } from "./construction.ts";
import { migrate } from "./migration.ts";

function fixture() {
  const w = generate(14, 128);
  const a = id(60, 60),
    b = a + 1,
    c = b + 1;
  const bypass = near(b).find((i) => i !== c && near(c).includes(i));
  for (const i of [a, b, c, bypass]) w.t[i] = 0;
  w.cities = [];
  return { w, a, b, c, bypass };
}
function advance(sim, t) {
  // Use real simulation advancement so operations, route cache and reopening interact.
  while (sim.state.time < t) sim.step(0, Math.min(0.2, t - sim.state.time));
}

test("la construcción cobra una sola vez, tarda segundos simulados y se conserva al guardar", () => {
  const { w, a, b, c } = fixture();
  const plan = build(w, {}, [a, b, c], 0);
  const works = constructionPlan({}, plan.next);
  assert.equal(works.closed, 2);
  assert.equal(works.partial, 0);
  const sim = new Sim(w, {}, false);
  const cash = sim.state.cash;
  sim.edit(plan.next, plan.total, [a, b, c], true);
  assert.equal(sim.state.cash, cash - plan.total);
  assert.equal(sim.state.spent, plan.total);
  assert.equal(workNotices(sim.state.ops.incidents).length, 1);
  assert.equal(workNotices(sim.state.ops.incidents)[0].links, 2);
  for (const v of [0, 5]) assert.deepEqual(sim.path(a, c, v), []);
  advance(sim, works.duration / 2);
  const stored = migrate({
    version: 2,
    id: 1,
    free: false,
    seed: w.seed,
    n: w.n,
    cities: w.cities,
    net: structuredClone(sim.net),
    state: structuredClone(sim.state),
    demand: 1,
  });
  const resumed = new Sim(w, stored.net, false, stored.state);
  assert.equal(resumed.blocked[pair(a, b)], 99);
  assert.equal(resumed.state.cash, cash - plan.total);
  assert.deepEqual(resumed.path(a, c, 0), []);
  advance(resumed, works.duration - 0.01);
  assert.deepEqual(resumed.path(a, c, 5), []);
  advance(resumed, works.duration + 0.01);
  assert.equal(resumed.state.ops.incidents.length, 0);
  assert.deepEqual(resumed.path(a, c, 0), [a, b, c]);
  assert.deepEqual(resumed.path(a, c, 5), [a, b, c]);
  assert.equal(resumed.state.cash, cash - plan.total);
});
test("una ampliación conserva un carril y los desvíos evitan los cierres temporales", () => {
  const { w, a, b, c, bypass } = fixture();
  let net = build(w, {}, [a, b, c], 5).next;
  net = build(w, net, [b, bypass, c], 5).next;
  const newer = build(w, net, [b, c], 3).next;
  const works = constructionPlan(net, newer, [b, c]);
  assert.equal(works.partial, 1);
  const sim = new Sim(w, net, true);
  sim.state.cars.push({
    id: 1,
    p: [a, b, c],
    k: 0,
    x: 0.3,
    s: 10,
    v: 0,
    l: 0,
    wait: 0,
    born: 0,
  });
  const before = sim.path(b, c, 0);
  assert.deepEqual(before, [b, c]);
  sim.edit(newer, 100, [b, c], true);
  assert.equal(sim.blocked[pair(b, c)], 1);
  assert.deepEqual(workDetour(sim.net, sim.state.ops.incidents, 0, b, c), [
    b,
    bypass,
    c,
  ]);
  assert.equal(route(newer, b, c, 0, {}, -1, sim.blocked).length > 1, true);
  advance(sim, works.duration + 0.01);
  assert.equal(sim.blocked[pair(b, c)], undefined);
  assert.deepEqual(sim.path(b, c, 0), [b, c]);
});
test("un cierre completo redirige un vehículo en otra vía antes de llegar al tramo en obras", () => {
  const { w, a, b, c, bypass } = fixture();
  let net = build(w, {}, [a, b, c], 5).next;
  net = build(w, net, [b, bypass, c], 5).next;
  const newNet = build(w, net, [b, c], 7).next;
  const sim = new Sim(w, net, true);
  sim.state.cars.push({
    id: 1,
    p: [a, b, c],
    k: 0,
    x: 0.3,
    s: 10,
    v: 0,
    l: 0,
    wait: 0,
    born: 0,
  });
  sim.edit(newNet, 100, [b, c], true);
  assert.equal(sim.blocked[pair(b, c)], 99);
  assert.deepEqual(sim.state.cars[0].p, [a, b, bypass, c]);
  assert.deepEqual(sim.path(b, c, 0), [b, bypass, c]);
  advance(sim, constructionPlan(net, newNet).duration + 0.01);
  assert.deepEqual(sim.path(b, c, 0), [b, c]);
});
test("la finalización de la obra no abre un tramo aún cerrado por un accidente", () => {
  const { w, a, b } = fixture();
  const net = build(w, {}, [a, b], 5).next;
  const sim = new Sim(w, net, true);
  command(sim, { action: "incident", i: a, j: b, value: 1 });
  assert.equal(sim.blocked[pair(a, b)], 1);
  const newNet = build(w, net, [a, b], 7).next;
  const works = constructionPlan(net, newNet);
  sim.edit(newNet, 50, [a, b], true);
  assert.equal(sim.blocked[pair(a, b)], 99);
  advance(sim, works.duration + 0.01);
  assert.equal(sim.blocked[pair(a, b)], 1);
  assert.deepEqual(sim.path(a, b, 0), []);
  advance(sim, 39);
  assert.deepEqual(sim.path(a, b, 0), [a, b]);
});
test("editar una señal no reinicia las obras; deshacer y demoler retiran sus cierres", () => {
  const { w, a, b } = fixture();
  const net = build(w, {}, [a, b], 5).next;
  const sim = new Sim(w, net, false);
  const newer = build(w, net, [a, b], 3).next;
  const cash = sim.state.cash;
  sim.edit(newer, 150, [a, b], true);
  const ev = sim.state.ops.incidents[0];
  const sign = { ...newer, [a]: newer[a].map((e) => ({ ...e, speed: 30 })) };
  sim.edit(sign, 0, [a], true);
  assert.equal(sim.state.ops.incidents[0].id, ev.id);
  assert.equal(sim.state.ops.incidents[0].end, ev.end);
  sim.edit(net, -150, [a, b], false);
  assert.equal(sim.state.ops.incidents.length, 0);
  assert.equal(sim.state.cash, cash);
  assert.deepEqual(sim.path(a, b, 0), [a, b]);
  sim.edit(newer, 150, [a, b], true);
  assert.equal(sim.state.ops.incidents.length, 1);
  sim.edit({}, -30, [a, b], true);
  tick(sim);
  assert.equal(sim.state.ops.incidents.length, 0);
  assert.deepEqual(sim.blocked, {});
});
test("en modo libre se puede completar la obra entera anticipadamente sin retirar accidentes", () => {
  const { w, a, b, c } = fixture();
  const sim = new Sim(w, {}, true);
  const net = build(w, {}, [a, b, c], 5).next;
  sim.edit(net, 100, [a, b, c], true);
  assert.equal(sim.state.ops.incidents.length, 2);
  command(sim, { action: "finishConstruction", i: a, j: b, value: 0 });
  assert.equal(sim.state.ops.incidents.length, 0);
  assert.deepEqual(sim.path(a, c, 0), [a, b, c]);
});

test("una prohibición temporal de un sentido no elimina la obra pendiente", () => {
  const { w, a, b } = fixture();
  const sim = new Sim(w, {}, false);
  const net = build(w, {}, [a, b], 5).next;
  sim.edit(net, 100, [a, b], true);
  const id = sim.state.ops.incidents[0].id;
  const closed = { ...net, [b]: net[b].map((e) => ({ ...e, lanes: 0 })) };
  sim.edit(closed, 0, [b], true);
  assert.equal(sim.state.ops.incidents[0].id, id);
  assert.deepEqual(sim.path(a, b, 0), []);
});
