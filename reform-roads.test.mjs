import test from "node:test";
import assert from "node:assert/strict";
import { cfg, names, roadCatalog, isMotorway } from "./config.ts";
import { roadProfile } from "./road-classes.ts";
import { build, route, defaults } from "./roads.ts";
import { constructionPlan } from "./construction.ts";
import { Sim } from "./sim.ts";
import { generate, id } from "./world.ts";
import { prefab, layout, snap } from "./interchanges.ts";
import { problem, pair, normalize } from "./mobility.ts";
const w = generate(12, 128);
w.t.fill(0);
w.cities = [];
const p = Array.from({ length: 31 }, (_, i) => id(40, 40) + i);
test("nueve clases ordenadas por coste y tiempo; peatonal prioriza seguridad y tierra inmediata", () => {
  assert.deepEqual(
    roadCatalog.map((i) => names[i]),
    [
      "Tierra",
      "Cemento",
      "Peatonal",
      "Urbana",
      "Secundaria",
      "Nacional",
      "Vía rápida",
      "Autovía",
      "Autopista",
    ],
  );
  for (let k = 1; k < roadCatalog.length; k++) {
    const [a, b] = roadCatalog.slice(k - 1, k + 1);
    assert.ok(cfg.price[a] < cfg.price[b]);
    // A pedestrian-priority street deliberately has lower traffic throughput
    // than a cement road; cost and construction time remain increasing.
    if (b !== 25) assert.ok(
      roadProfile(a).daily * cfg.lanes[a] < roadProfile(b).daily * cfg.lanes[b],
    );
    const da = constructionPlan({}, build(w, {}, p, a).next).duration;
    const db = constructionPlan({}, build(w, {}, p, b).next).duration;
    assert.ok(da < db, names[b] + ": " + db + " vs " + da);
  }
  const n = build(w, {}, p, 20);
  const s = new Sim(w, {}, false);
  s.edit(n.next, n.total, p, true);
  assert.equal(s.state.ops.incidents.length, 0);
  assert.deepEqual(s.path(p[0], p.at(-1), 0), p);
  assert.equal(s.state.cash, cfg.budget - n.total);
});
test("la sustitución inmediata por tierra elimina cierres pendientes sin cobro duplicado", () => {
  const a = p[0],
    b = p[1],
    s = new Sim(w, {}, false);
  const n = build(w, {}, [a, b], 22);
  s.edit(n.next, n.total, [a, b], true);
  assert.equal(s.blocked[pair(a, b)], 99);
  const dirt = build(w, s.net, [a, b], 20);
  s.edit(dirt.next, dirt.total, [a, b], true);
  assert.equal(s.blocked[pair(a, b)], undefined);
  assert.equal(s.state.ops.incidents.length, 0);
  assert.deepEqual(s.path(a, b, 0), [a, b]);
});
test("autopista de 2+2 sin cruces a nivel, enlaces sin degradar carretera existente", () => {
  const n = build(w, {}, p, 24);
  const s = new Sim(w, n.next, true);
  assert.equal(problem(n.next), "");
  assert.ok(
    !defaults(24).access && defaults(24).median && defaults(24).lanes === 2,
  );
  assert.equal(normalize({ ...defaults(24), lanes: 1 }).lanes, 2);
  const mid = p[15];
  const connected = build(w, n.next, [mid, mid + 512], 2);
  assert.notEqual(problem(connected.next), "");
  assert.equal(snap(n.next, mid).center, mid);
  const b = prefab(w, n.next, mid, { ...layout, kind: 2 });
  assert.equal(b.error, "");
  assert.ok(b.ramps.length === 4 && b.movements.length);
  for (let k = 1; k < p.length; k++)
    assert.equal(b.next[p[k - 1]].find((e) => e.to === p[k]).type, 24);
  assert.ok(
    Object.values(b.next)
      .flat()
      .filter((e) => isMotorway(e.type))
      .every((e) => e.lanes === 2),
  );
  assert.deepEqual(s.path(p[0], p.at(-1), 0), []); // motorway cannot spawn/terminate traffic directly
  assert.ok(
    b.movements.some((path) =>
      path.some((i, k) =>
        b.next[i]?.some((e) => e.to === path[k + 1] && e.type === 24),
      ),
    ),
  );
  assert.deepEqual(route(n.next, p[0], p.at(-1), 5), []);
});
