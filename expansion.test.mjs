import test from "node:test";
import assert from "node:assert/strict";
import { generate, id, near, xy, layer } from "./world.ts";
import { layout, prefab, snap } from "./interchanges.ts";
import { Sim } from "./sim.ts";
import { build, limit, defaults, upkeep } from "./roads.ts";
import { editBatch, paths, choose, selection, selected } from "./batch.ts";
import { bend, section, shift, trajectory } from "./geometry.ts";
import { migrate } from "./migration.ts";
import { cfg } from "./config.ts";
const w = generate(0, 128);
w.t.fill(0);
const a = id(60, 60),
  p = Array.from({ length: 28 }, (_, k) => a + k);
const car = (id, v, p, x = 0) => ({
  id,
  p,
  x,
  v,
  k: 0,
  s: 70,
  l: 0,
  born: 0,
  wait: 0,
});
test("arcos tangentes y separación de carril constantes en los seis ejes", () => {
  for (const b of near(a))
    for (const d of near(a)) {
      if (b === d) continue;
      const arc = bend(b, a, d),
        start = arc.at(0),
        end = arc.at(1);
      for (const [k, i] of [
        [start, b],
        [end, d],
      ])
        assert.ok(
          Math.hypot(
            k.x - (xy(i)[0] + xy(a)[0]) / 2,
            k.y - (xy(i)[1] + xy(a)[1]) / 2,
          ) < 1e-8,
        );
      const n = build(w, {}, [b, a, d], 6).next;
      for (let l of [0, 1]) {
        const left = trajectory(n, -1, b, a, d, 1, l),
          right = trajectory(n, b, a, d, -1, 0, l);
        assert.ok(Math.hypot(left.x - right.x, left.y - right.y) < 1e-8);
        assert.equal(left.angle, right.angle);
        for (let t = 0; t <= 1; t += 0.1) {
          let pose = arc.at(t),
            s = section(n, a, d),
            u = shift(pose, s.offset(l));
          assert.ok(
            Math.abs(Math.hypot(u.x - pose.x, u.y - pose.y) - s.offset(l)) <
              1e-8,
          );
        }
      }
    }
});
test("velocidades por tipo de vehículo y vía", () => {
  for (const [type, expected] of [
    [5, [90, 80, 70, 75]],
    [6, [120, 110, 90, 100]],
  ])
    assert.deepEqual(
      expected.map((_, v) => limit({ ...defaults(type), ground: 0 }, v)),
      expected,
    );
  assert.ok(
    cfg.lengths[2] > cfg.lengths[0] &&
      cfg.acceleration[2] < cfg.acceleration[0],
  );
});
for (const type of [5, 6])
  test("adelanta a un camión y vuelve con separación en vía " + type, () => {
    const net = build(w, {}, p, type).next;
    for (const edges of Object.values(net))
      for (const e of edges) e.passing = true;
    const sim = new Sim(w, net, true),
      fast = car(1, 0, p, 0.15),
      slow = car(2, 2, p, 0.54);
    sim.state.cars.push(fast, slow);
    let used = false;
    for (let i = 0; i < 95; i++) {
      sim.step(0);
      used ||= fast.l !== 0;
      if (fast.l === slow.l)
        assert.ok(Math.abs(fast.k + fast.x - slow.k - slow.x) > 0.23);
    }
    assert.ok(used && fast.l === 0 && fast.k + fast.x > slow.k + slow.x + 0.3);
  });
test("sin adelantamiento si faltan metros o hay tráfico frontal", () => {
  for (const opposite of [false, true]) {
    const net = build(w, {}, p, 5).next;
    for (const es of Object.values(net)) for (const e of es) e.passing = true;
    const sim = new Sim(w, net, true),
      path = opposite ? p : p.slice(0, 3);
    sim.state.cars.push(car(1, 0, path, 0.15), car(2, 2, path, 0.54));
    if (opposite) sim.state.cars.push(car(3, 0, [p[3], p[2], p[1], p[0]]));
    sim.step(0);
    assert.equal(sim.state.cars[0].l, 0);
  }
});
test("selección, rutas alternativas y edición sin cambiar propiedades ajenas", () => {
  const b = a + 1,
    d = near(a)[1],
    net = build(w, build(w, {}, [a, b], 5).next, [a, d, b], 5).next;
  assert.equal(paths(net, a, b).length, 2);
  const s = choose(choose(selection(), net, a), net, b),
    links = selected({ ...s, option: 1 });
  assert.equal(links.length, 2);
  const speed = editBatch(net, links, 1, 0, 45);
  const marking = editBatch(speed.next, links, 0, 1, 1);
  assert.equal(marking.total, 4 * cfg.mark);
  assert.equal(marking.next[a].find((e) => e.to === d).speed, 45);
  assert.equal(marking.next[d].find((e) => e.to === a).speed, 90);
  assert.equal(marking.next[a].find((e) => e.to === b).passing, false);
  assert.equal(
    editBatch(speed.next, links, 0, 0, 80).current,
    "Configuración mixta",
  );
  assert.equal(net[a][1].speed, 90);
});
test("8 enlaces × 6 rotaciones × 2 orientaciones × 3 tamaños", () => {
  for (let kind = 0; kind < 8; kind++)
    for (let rotation = 0; rotation < 6; rotation++)
      for (const flip of [false, true])
        for (let size = 0; size <= 2; size++) {
          const b = prefab({ ...w, cities: [] }, {}, a, { kind, rotation, flip, size });
          assert.equal(
            b.error,
            "",
            JSON.stringify({ kind, rotation, flip, size }),
          );
          assert.equal(b.ramps.length, [1, 1, 4, 4, 4, 4, 8, 2][kind]);
          assert.ok(b.total > 0 && upkeep(b.next) > 0);
          for (const ramp of b.ramps)
            assert.ok(
              b.movements.some((m) =>
                m.some((u, k) => u === ramp[0] && m[k + 1] === ramp[1]),
              ),
            );
          for (const e of Object.values(b.next).flat())
            if (e.type === 6) assert.equal(e.lanes, 2);
        }
});
test("diamante sobre autovía existente, cuatro rampas con tráfico y guardado", () => {
  const net = build(w, {}, p, 6).next,
    center = p[9],
    b = prefab(w, net, center, { ...layout, kind: 2 });
  assert.equal(snap(net, center).center, center);
  assert.equal(b.error, "");
  assert.ok(!net[center + 2 * layer]);
  assert.ok(b.next[center + 2 * layer]);
  assert.equal(
    Object.values(b.next)
      .flat()
      .reduce((n, e) => n + e.paid, 0) -
      Object.values(net)
        .flat()
        .reduce((n, e) => n + e.paid, 0),
    b.total,
  );
  const sim = new Sim(w, b.next, true);
  for (const [k, ramp] of b.ramps.entries()) {
    const path = b.movements.find((m) =>
      m.some((u, i) => u === ramp[0] && m[i + 1] === ramp[1]),
    );
    sim.state.cars.push(car(k + 1, 0, path));
  }
  for (let k = 0; k < 1800 && sim.state.cars.length; k++) sim.step(0);
  assert.equal(sim.state.done, 4);
  assert.equal(sim.state.ops.servedRamp, 4);
  const save = migrate(
    structuredClone({ version: 2, net: b.next, state: sim.state }),
  );
  assert.deepEqual(save.net, b.next);
});
test("una reserva bloquea la colocación sin mutar el grafo", () => {
  const old = w.t[a];
  w.t[a] = 7;
  const net = {},
    b = prefab(w, net, a, { ...layout, kind: 2 });
  w.t[a] = old;
  assert.ok(b.error && b.preview.bad.length);
  assert.deepEqual(net, {});
});
test("alcance desde tres hexágonos sin quedarse detrás del camión", () => {
  const path = Array.from({ length: 60 }, (_, k) => a + k);
  const n = build(w, {}, path, 5).next;
  for (const es of Object.values(n)) for (const e of es) e.passing = true;
  const sim = new Sim(w, n, true),
    fast = { ...car(0, 0, path), s: 0 },
    slow = { ...car(1, 2, path), s: 0, k: 3 };
  sim.state.cars.push(fast, slow);
  for (let i = 0; i < 530; i++) {
    sim.step(0);
    if (fast.l === slow.l)
      assert.ok(Math.abs(fast.k + fast.x - slow.k - slow.x) > 0.23);
  }
  assert.ok(fast.k > slow.k && fast.l === 0);
});
