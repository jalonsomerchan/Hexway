import test from "node:test";
import assert from "node:assert/strict";
import { cfg, names } from "./config.ts";
import { generate, id, near } from "./world.ts";
import { build, defaults, route } from "./roads.ts";
import { ring, ringReservation, laneOK, problem } from "./mobility.ts";
import { Sim } from "./sim.ts";
import { prefab, layout, titles } from "./interchanges.ts";
import {
  auxEligible,
  installAux,
  installClimb,
  configureT,
  turboRing,
  serviceParallel,
  bypassRing,
} from "./road-options.ts";

const w = generate(0, 128);
w.t.fill(0);
// Generic interchange geometry is tested outside municipal zones.
w.cities = [];
const center = id(60, 60);
const row = Array.from({ length: 16 }, (_, k) => center + k);
const car = (id, v, p, k = 0, x = 0) => ({
  id,
  v,
  p,
  k,
  x,
  s: 0,
  l: 0,
  born: 0,
  wait: 0,
});
test("carriles de aceleración/deceleración reservados a rampas, sin alterar los 2+2", () => {
  const b = prefab(w, {}, center, { ...layout, kind: 2 });
  assert.equal(b.error, "");
  for (const [i, es] of Object.entries(b.next))
    for (const e of es.filter((e) => e.aux)) {
      assert.ok(auxEligible(b.next, +i, e, e.aux));
      const no = installAux(b.next, +i, e, 0);
      assert.equal(no.error, "");
      const edge = no.next[i].find((f) => f.to === e.to);
      const added = installAux(no.next, +i, edge, e.aux);
      assert.equal(added.error, "");
      assert.equal(added.total, cfg.extra);
      assert.equal(added.next[i].find((f) => f.to === e.to).lanes, 2);
    }
  let n = build(w, {}, row, 6).next;
  assert.ok(installAux(n, center, n[center][0], 1).error);
  assert.ok(installAux(n, center, n[center][0], -1).error);
});
test("carril de subida separa tráfico pesado y coches y limita a pendientes", () => {
  const world = { ...w, t: w.t.slice() };
  for (const i of row) world.t[i] = 2;
  const n = build(world, {}, row, 5).next;
  const links = row.slice(1).map((j, k) => [row[k], j]);
  const result = installClimb(n, links, true);
  assert.equal(result.error, "");
  assert.ok(result.total > 0);
  const edge = result.next[center].find((f) => f.to === row[1]);
  assert.equal(edge.lanes, 2);
  assert.ok(laneOK(edge, 1, 2));
  assert.ok(laneOK(edge, 0, 0));
  assert.ok(!laneOK(edge, 0, 2));
  assert.ok(!laneOK(edge, 1, 0));
  assert.deepEqual(route(result.next, row[0], row.at(-1), 2), row);
  assert.deepEqual(route(result.next, row[0], row.at(-1), 0), row);
  const sim = new Sim(world, result.next, true);
  const fast = car(1, 0, row, 0, 0),
    slow = car(2, 2, row, 0, 0.4);
  sim.state.cars.push(fast, slow);
  sim.step(0);
  assert.equal(fast.l, 0);
  assert.equal(slow.l, 1);
  for (let k = 0; k < 110; k++) sim.step(0);
  assert.ok(fast.k + fast.x > slow.k + slow.x);
  assert.ok(installClimb(build(w, {}, row, 5).next, links, true).error);
});
test("cruce en T asigna prioridad en entrada y ceda o STOP en brazo lateral", () => {
  const [east, northeast, , , ,] = near(center),
    west = near(center)[3];
  const n = build(
    w,
    build(w, {}, [west, center, east], 5).next,
    [center, northeast],
    7,
  ).next;
  for (const stop of [false, true]) {
    const r = configureT(n, center, stop);
    assert.equal(r.error, "");
    for (const a of [east, west])
      assert.equal(r.next[a].find((f) => f.to === center).approach, 0);
    assert.equal(
      r.next[northeast].find((f) => f.to === center).approach,
      stop ? 1 : 2,
    );
  }
});
test("turbo separa los sectores de circulación sin liberar la misma salida", () => {
  const [east, ne, nw, west] = near(center);
  let n = build(w, {}, [east, center, west], 5).next;
  n = build(w, n, [center, ne], 5).next;
  n = build(w, n, [center, nw], 5).next;
  const r = turboRing(n, center);
  assert.equal(r.error, "");
  assert.ok(r.next[center].every((e) => e.ring === 2 && e.turbo));
  const e = r.next[center][0],
    normal = { ...e, turbo: false };
  let separated = false;
  for (let a = 0; a < 6; a++)
    for (let b = 0; b < 6; b++)
      for (let c = 0; c < 6; c++)
        for (let d = 0; d < 6; d++) {
          if (a === b || c === d) continue;
          const overlap = ringReservation(e, a, b) & ringReservation(e, c, d);
          if (b === d) assert.ok(overlap);
          if (
            !overlap &&
            ringReservation(normal, a, b) & ringReservation(normal, c, d)
          )
            separated = true;
        }
  assert.ok(separated);
});
test("tres nuevas plantillas verificadas en todas las orientaciones y tamaños", () => {
  for (let kind = 8; kind < titles.length; kind++)
    for (let rotation = 0; rotation < 6; rotation++)
      for (const flip of [false, true])
        for (const size of [0, 1, 2]) {
          const b = prefab(w, {}, center, { kind, rotation, flip, size });
          assert.equal(
            b.error,
            "",
            JSON.stringify({ kind, rotation, flip, size }),
          );
          assert.ok(b.movements.length && b.ramps.length > 0);
          for (const e of Object.values(b.next).flat())
            if (e.type === 6) assert.equal(e.lanes, 2);
          if (kind === 8)
            assert.ok(
              Object.values(b.next)
                .flat()
                .some((e) => e.type === 23 && e.lanes === 2),
            );
          if (kind === 9)
            assert.ok(
              Object.values(b.next)
                .flat()
                .some((e) => e.turbo && e.ring === 2),
            );
        }
});
test("vías de servicio paralelas sin convertir la autovía o conectar a nivel", () => {
  const net = build(w, {}, row, 6).next;
  for (const dir of [-1, 1]) {
    const b = serviceParallel(w, net, row[4], row[5], dir, true);
    assert.equal(b.error, "");
    for (const i of row) assert.deepEqual(b.next[i], net[i]);
    const service = Object.keys(b.next)
      .map(Number)
      .filter((i) => !net[i]);
    assert.equal(service.length, row.length);
    assert.ok(service.every((i) => b.next[i].every((e) => e.type === 2)));
    assert.ok(route(b.next, service[0], service.at(-1), 0).length > 1);
  }
});
test("travesía, variante y circunvalación tienen perfiles y accesos distintos", () => {
  assert.equal(names.length, cfg.lanes.length);
  assert.equal(names.length, cfg.speed.length);
  assert.equal(names.length, cfg.price.length);
  assert.ok(
    defaults(16).sidewalk && defaults(16).access && defaults(16).speed === 40,
  );
  assert.ok(
    !defaults(17).access &&
      defaults(17).speed === 90 &&
      defaults(17).lanes === 1,
  );
  assert.ok(
    !defaults(18).access && defaults(18).median && defaults(18).lanes === 2,
  );
  const world = {
    ...w,
    cities: [{ i: center, pop: 1000, name: "Test", type: 0 }],
  };
  assert.match(bypassRing(world, {}, center, 4).error,/Dentro de la ciudad/);
  const r = bypassRing(world, {}, center, 8);
  assert.equal(r.error, "");
  assert.equal(Object.keys(r.next).length, 48);
  assert.equal(problem(r.next), "");
  assert.ok(
    Object.values(r.next).every(
      (edges) =>
        edges.length === 2 &&
        edges.every((e) => e.type === 23 && e.lanes === 2),
    ),
  );
  const reserve = { ...world, t: world.t.slice() };
  reserve.t[center + 8] = 7;
  assert.ok(bypassRing(reserve, {}, center, 8).error);
});

test("convertir un cruce en turbo sustituye controles previos por ceda y conserva el acceso nuevo", () => {
  const [east, ne, nw, west] = near(center);
  let n = build(w, {}, [east, center, west], 5).next;
  n = build(w, n, [center, ne], 5).next;
  n = configureT(n, center, true).next;
  const r = turboRing(n, center);
  assert.equal(r.error, "");
  for (const i of [east, ne, west])
    assert.equal(r.next[i].find((e) => e.to === center).approach, 2);
  const expanded = build(w, r.next, [center, nw], 5).next;
  assert.equal(expanded[nw].find((e) => e.to === center).approach, 2);
  const removed = ring(expanded, center, 0, 2);
  assert.equal(removed.next[nw].find((e) => e.to === center).approach, -1);
});
