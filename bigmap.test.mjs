import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  generate,
  mapPresets,
  mapBudget,
  defaultMapSize,
  layer,
  near,
  dist,
  id,
  X,
  Y,
  xy,
  pick,
  rand,
} from "./world.ts";
import { pair } from "./mobility.ts";
import { build, plan, route } from "./roads.ts";
import { Sim } from "./sim.ts";
import { prepareScenario } from "./region.ts";
import { SpatialIndex, roadWindow, roadComponents } from "./spatial.ts";

test("los tres tamaños clásicos conservan exactamente semillas de partidas anteriores", () => {
  for (const [n, seed, hash] of [
    [
      128,
      0,
      "11477ada488e785034cf4dc3621b6ab53be7f5596e7f2ef189bc6503c7cad14d",
    ],
    [
      192,
      73,
      "ba5f7e5f8b7368e2844c36ed1811be50f4f290dadeb8dc1f4f77ef59bdf01bd2",
    ],
    [
      256,
      124,
      "8ced685694ee19022d2e9fb0432a420b48df55331db17ae0b294666513630b72",
    ],
  ]) {
    const w = generate(seed, n);
    assert.equal(
      createHash("sha256")
        .update(w.t)
        .update(JSON.stringify(w.cities))
        .digest("hex"),
      hash,
    );
  }
  assert.equal(defaultMapSize, 288);
});
test("mapas grandes con ciudades más separadas, accesibles y conexión inicial asequible", () => {
  for (const [p, count] of mapPresets
    .filter((p) => p.n > 256)
    .map((p, i) => [p, [26, 31, 36][i]])) {
    for (const seed of [0, 1, 7, 23, 71, 997, 10008, 999999]) {
      const w = generate(seed, p.n);
      assert.equal(w.cities.length, count);
      assert.equal(w.t.length, layer);
      const seen = new Uint8Array(layer),
        q = new Int32Array(p.n * p.n);
      let read = 0,
        write = 1;
      q[0] = w.cities[0].i;
      seen[q[0]] = 1;
      while (read < write)
        for (const j of near(q[read++]))
          if (
            j >= 0 &&
            j < layer &&
            X(j) < p.n &&
            Y(j) < p.n &&
            w.t[j] !== 7 &&
            !seen[j]
          ) {
            seen[j] = 1;
            q[write++] = j;
          }
      for (const a of w.cities) {
        assert.ok(seen[a.i]);
        assert.ok(
          X(a.i) >= 9 && X(a.i) < p.n - 9 && Y(a.i) >= 9 && Y(a.i) < p.n - 9,
        );
        assert.equal(pick(...xy(a.i), p.n), a.i);
        for (const b of w.cities)
          if (a !== b) assert.ok(dist(a.i, b.i) >= p.spacing);
      }
      const a = w.cities[0],
        b = w.cities
          .slice(1)
          .sort(
            (a, b) => dist(w.cities[0].i, a.i) - dist(w.cities[0].i, b.i),
          )[0];
      assert.ok(dist(a.i, b.i) <= p.spacing * 1.25);
      const path = plan(w, a.i, b.i, 5);
      assert.equal(path[0], a.i);
      assert.equal(path.at(-1), b.i);
      assert.ok(build(w, {}, path, 5).total <= mapBudget(p.n) * 0.65);
      assert.equal(
        prepareScenario(w, 3).cash,
        Math.round(mapBudget(p.n) * 0.65),
      );
    }
  }
});
test("el mapa máximo mantiene hueco de empaquetado y no confunde terreno, túnel y elevado", () => {
  const n = 480,
    w = generate(124, n),
    a = id(n - 1, n - 1),
    b = id(n - 2, n - 1),
    c = id(n - 3, n - 1);
  for (const i of [a, b, c]) w.t[i] = 0;
  const surface = build(w, {}, [c, b, a], 5).next;
  const elevated = build(w, {}, [c, b, a], 13).next;
  assert.ok(surface[b]);
  assert.ok(elevated[b + 2 * layer]);
  assert.ok(!elevated[b + layer]);
  for (const i of [a, b, c, b + layer, b + 2 * layer])
    assert.deepEqual(xy(i), xy(i % layer));
  assert.throws(() => generate(0, 512), /cuadrícula/);
});
test("índice espacial devuelve los mismos nodos visibles que el barrido completo", () => {
  const nodes = [];
  for (let k = 0; k < 20000; k++) {
    const i =
      id(Math.floor(rand(k * 5) * 480), Math.floor(rand(k * 19 + 3) * 480)) +
      layer * (k % 3);
    nodes.push(i);
  }
  const unique = [...new Set(nodes)].sort((a, b) => a - b),
    index = new SpatialIndex();
  index.rebuild(unique, (i) => i);
  for (const [x, y, r, b, margin] of [
    [0, 0, 50, 45, 2],
    [140, 180, 200, 230, 1],
    [-20, 380, 480, 425, 2],
    [250, 150, 270, 180, 0],
  ]) {
    const expected = unique.filter((i) => {
      const [u, v] = xy(i);
      return (
        u >= x - margin && u < r + margin && v >= y - margin && v < b + margin
      );
    });
    assert.deepEqual(roadWindow(index, x, y, r, b, margin), expected);
  }
});
test("el índice de componentes descarta conexiones imposibles y se invalida al construir", () => {
  const w = generate(0, 480),
    a = id(100, 100),
    b = a + 1,
    c = b + 1,
    d = c + 1;
  for (const i of [a, b, c, d]) w.t[i] = 0;
  const n = build(w, build(w, {}, [a, b], 5).next, [c, d], 5).next;
  const comp = roadComponents(n);
  assert.notEqual(comp.get(a), comp.get(d));
  const sim = new Sim(w, n, true);
  assert.deepEqual(sim.path(a, d, 0), []);
  const joined = build(w, n, [b, c], 5).next;
  sim.edit(joined, 0, [b, c]);
  assert.deepEqual(sim.path(a, d, 0), [a, b, c, d]);
  assert.deepEqual(route(joined, a, d, 0, {}, -1, { [pair(b, c)]: 99 }), []);
  sim.edit(n, 0, [b, c]);
  assert.deepEqual(sim.path(a, d, 0), []);
});
