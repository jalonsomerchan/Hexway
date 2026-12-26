import test from "node:test";
import assert from "node:assert/strict";
import { defaults, route } from "./roads.ts";
import { equip, equipmentCosts, variableCap } from "./equipment.ts";
import { posted, riskFactor, targetSpeed } from "./safety.ts";
import { chooseCrossing } from "./crossings.ts";
import { Sim, initial } from "./sim.ts";
import { generate, id, near } from "./world.ts";
import { migrate } from "./migration.ts";
const w = generate(0, 128);
const a = id(40, 40),
  b = near(a)[0];
const edge = (to, type = 5) => ({
  ...defaults(type),
  to,
  paid: 100,
  ground: 0,
});
const net = () => ({ [a]: [edge(b)], [b]: [edge(a)] });
const car = (p) => ({
  id: 0,
  p,
  k: 0,
  x: 0,
  s: 0,
  v: 0,
  l: 0,
  wait: 0,
  born: 0,
});
test("el panel variable reduce el límite anunciado y la velocidad objetivo según condiciones", () => {
  const n = net(),
    P = equip(n, a, b, { variableLimit: 2 });
  const e = P.next[a][0];
  assert.equal(P.total, equipmentCosts.variable);
  assert.equal(posted(e, 0, 0, 0), 90);
  assert.equal(posted(e, 0, 1, 0), 70);
  assert.equal(posted(e, 0, 2, 0), 50);
  assert.equal(posted(e, 0, 0, 2), 60);
  assert.equal(posted(P.next[b][0], 0, 2, 3), 90);
  assert.equal(equip(P.next, a, b, { variableLimit: 1 }).total, 0);
  assert.ok(
    targetSpeed(car([a, b]), e, 2, 0) < targetSpeed(car([a, b]), e, 0, 0),
  );
  assert.equal(variableCap({ ...e, speed: 5 }, 2, 6), 5);
});
test("el límite variable llega al simulador y a las mediciones de velocidad", () => {
  const path = Array.from({ length: 8 }, (_, k) => a + k);
  function trial(variableLimit) {
    const n = {};
    for (let k = 1; k < path.length; k++) {
      const i = path[k - 1],
        j = path[k];
      (n[i] ??= []).push({ ...edge(j), variableLimit, radar: true });
      (n[j] ??= []).push({ ...edge(i), variableLimit, radar: true });
    }
    const s = new Sim(w, n, true);
    s.state.ops.weather = 2;
    s.state.ops.weatherMode = 2;
    s.state.cars.push(car(path));
    let max = 0;
    for (let j = 0; j < 90; j++) {
      s.step(0);
      max = Math.max(max, s.state.cars[0]?.s || 0);
    }
    return max;
  }
  assert.ok(trial(2) < trial(0) * 0.8);
});
test("panel orientativo altera una ruta equivalente solo si coincide con el destino", () => {
  const x = near(a)[0],
    y = near(a)[1];
  const d = near(x).find(
    (j) => j !== a && j !== y && near(y).includes(j) && !near(a).includes(j),
  );
  assert.ok(d !== undefined);
  const n = {
    [a]: [edge(x), edge(y)],
    [x]: [edge(a), edge(d)],
    [y]: [edge(a), edge(d)],
    [d]: [edge(x), edge(y)],
  };
  const base = route(n, a, d, 0);
  assert.equal(base.length, 3);
  const alt = base[1] === x ? y : x;
  const p = equip(n, a, alt, { guideTo: d });
  assert.equal(p.total, equipmentCosts.direction);
  assert.equal(route(p.next, a, d, 0)[1], alt);
  assert.equal(p.next[alt].find((e) => e.to === a).guideTo, -1);
  assert.deepEqual(route(equip(n, a, alt, { guideTo: a }).next, a, d, 0), base);
});
test("pasarela, mediana y guardarraíl son físicos bidireccionales y se cobran una vez", () => {
  const before = net(),
    p = equip(before, a, b, { overpass: true, median: true, guardrail: true });
  assert.equal(
    p.total,
    equipmentCosts.overpass + equipmentCosts.median + equipmentCosts.guardrail,
  );
  const e = p.next[a][0],
    back = p.next[b][0];
  assert.ok(
    e.overpass &&
      back.overpass &&
      e.median &&
      back.median &&
      e.guardrail &&
      back.guardrail,
  );
  assert.ok(p.next[a][0].paid - p.total === before[a][0].paid);
  assert.equal(back.paid, before[b][0].paid);
  assert.equal(
    equip(p.next, b, a, { overpass: true, median: true, guardrail: true })
      .total,
    0,
  );
  assert.ok(chooseCrossing(p.next, w, a, 7, 0)?.raised);
  assert.equal(
    chooseCrossing(equip(before, a, b, { guardrail: true }).next, w, a, 7, 0),
    undefined,
  );
  const risk = (e) => riskFactor(e, 70, false, 0, 0, 0, 1, false);
  assert.ok(risk(e) < risk(before[a][0]));
  assert.match(
    equip({ [a]: [edge(b, 6)], [b]: [edge(a, 6)] }, a, b, { median: false })
      .error,
    /mediana/,
  );
  assert.match(
    equip({ [a]: [edge(b, 6)], [b]: [edge(a, 6)] }, a, b, { overpass: true })
      .error,
    /pasarela/i,
  );
});
test("la migración conserva equipamiento y añade valores seguros a partidas antiguas", () => {
  const n = net(),
    e = n[a][0],
    f = n[b][0];
  Object.assign(e, { guideTo: b, variableLimit: 2, guardrail: true });
  delete f.guideTo;
  delete f.variableLimit;
  delete f.guardrail;
  const s = migrate({ version: 2, net: n, state: initial() });
  assert.equal(s.net[a][0].guideTo, b);
  assert.equal(s.net[a][0].variableLimit, 2);
  assert.equal(s.net[a][0].guardrail, true);
  assert.equal(s.net[b][0].guideTo, -1);
  assert.equal(s.net[b][0].variableLimit, 0);
  assert.equal(s.net[b][0].guardrail, false);
});
