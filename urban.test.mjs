import test from "node:test";
import assert from "node:assert/strict";
import { initialUrbanNetwork } from "./urban.ts";
import {
  urbanTiles,
  urbanSegment,
  urbanConstructionProblem,
  intercityCenters,
} from "./urban-zones.ts";
import { generate, dist, near, id, mapPresets, layer } from "./world.ts";
import {
  build,
  planCityRoad,
  buildCityRoad,
  defaults,
  route,
  upkeep,
  walkable,
  limit,
} from "./roads.ts";
import { roadComponents } from "./spatial.ts";
import { laneOK, problem, ring, normalize, pair } from "./mobility.ts";
import { posted, physical, targetSpeed } from "./safety.ts";
import { prefab, layout } from "./interchanges.ts";
import { editBatch } from "./batch.ts";
import { prepareScenario } from "./region.ts";
import { Sim, initial } from "./sim.ts";

test("starter networks in all map sizes are connected locally, deterministic, and never link two cities", () => {
  for (const p of mapPresets)
    for (const seed of [0, 12, 731]) {
      const w = generate(seed, p.n),
        n = initialUrbanNetwork(w),
        cells = urbanTiles(w);
      assert.deepEqual(initialUrbanNetwork(w), n);
      assert.equal(upkeep(n), 0);
      assert.equal(problem(n), "");
      assert.equal(urbanConstructionProblem(w, {}, n), "");
      const components = roadComponents(n);
      assert.equal(intercityCenters(w, components).size, 0);
      assert.equal(
        new Set(w.cities.map((c) => components.get(c.i))).size,
        w.cities.length,
      );
      for (const c of w.cities) {
        assert.ok(n[c.i]?.length >= 2, c.name);
        const local = Object.keys(n)
          .map(Number)
          .filter((i) => dist(c.i, i) <= 4);
        assert.ok(local.length >= 8, c.name);
        assert.ok(local.length <= 16, "simple town streets");
        assert.ok(
          local.every((i) => components.get(i) === components.get(c.i)),
        );
        assert.ok(
          local.some((i) => n[i].some((e) => e.type === 25)),
          c.name,
        );
      }
      for (const [k, es] of Object.entries(n))
        for (const e of es) {
          const i = +k;
          assert.ok(cells.has(i) && cells.has(e.to));
          assert.ok(near(i).includes(e.to));
          assert.ok([2, 25].includes(e.type) && e.paid === 0);
          assert.ok(n[e.to]?.some((f) => f.to === i && f.type === e.type));
        }
    }
});
test("intercity construction transitions into urban streets at each boundary with correct cost", () => {
  for (const seed of [0, 19, 88]) {
    const w = generate(seed, 128),
      n = initialUrbanNetwork(w),
      u = urbanTiles(w);
    const a = w.cities[0].i,
      b = w.cities[2].i;
    const path = planCityRoad(w, a, b, 22);
    assert.ok(path.length > 7);
    const r = buildCityRoad(w, n, path, 22);
    assert.equal(r.error, "");
    assert.ok(r.total > 0 && r.urbanCount > 0);
    assert.equal(urbanConstructionProblem(w, n, r.next), "");
    assert.ok(route(r.next, a, b, 0).length > 1);
    assert.ok(
      route(r.next, a, b, 2).length > 1,
      "freight still uses urban arteries",
    );
    assert.equal(intercityCenters(w, roadComponents(r.next)).size >= 2, true);
    for (let i = 1; i < path.length; i++) {
      const e = r.next[path[i - 1]].find((e) => e.to === path[i]);
      assert.ok(e);
      if (urbanSegment(u, path[i - 1], path[i])) assert.equal(e.type, 2);
      else assert.ok([22, 11].includes(e.type));
    }
    const s = new Sim(w, r.next, false);
    assert.ok(s.intercity.has(a) && s.intercity.has(b));
  }
});
test("urban motorway/ramp/elevated/bridge construction, prefab and batch upgrades rejected atomically", () => {
  const w = generate(0, 128),
    a = w.cities[0].i,
    b = near(a)[0],
    n = initialUrbanNetwork(w);
  for (const t of [6, 24, 11, 12, 13, 15, 9, 10]) {
    assert.deepEqual(planCityRoad(w, a, b, t), []);
    const r = buildCityRoad(w, n, [a, b], t);
    assert.match(r.error, /Dentro de la ciudad/);
    assert.equal(r.next, n);
    assert.equal(r.total, 0);
  }
  assert.match(prefab(w, n, a, layout).error, /Dentro de la ciudad/);
  const old = build(w, {}, [a, b], 5).next;
  // A legacy road may be kept or its speed edited, but not upgraded to a national road.
  assert.equal(urbanConstructionProblem(w, old, old), "");
  assert.match(urbanConstructionProblem(w, {}, old), /Dentro de la ciudad/);
  const r = editBatch(old, [[a, b]], 0, 8, 6, 0, w);
  assert.match(r.error, /Dentro de la ciudad/);
  assert.equal(editBatch(old, [[a, b]], 0, 8, 0, 0, w).error, "");
});
test("pedestrian-priority road admits local vehicles, bikes and walkers, but speed remains <=30", () => {
  const w = generate(0, 128),
    a = w.cities[0].i,
    b = near(a)[0],
    e = { ...defaults(25), to: b, ground: 0, paid: 70 };
  assert.equal(e.speed, 30);
  assert.equal(e.lanes, 1);
  assert.ok(walkable(e));
  for (const v of [0, 1, 4, 5]) assert.ok(laneOK(e, 0, v));
  for (const v of [2, 3]) assert.ok(!laneOK(e, 0, v));
  assert.equal(limit(e, 0), 30);
  assert.equal(physical(e, 0), 30);
  assert.equal(posted({ ...e, speed: 100 }), 30);
  for (let id = 1; id <= 100; id++)
    assert.ok(targetSpeed({ id, v: 0, l: 0 }, e) <= 30);
  assert.ok(problem({ [a]: [{ ...e, speed: 50 }] }));
  assert.ok(problem({ [a]: [{ ...e, lanes: 2 }] }));
  assert.ok(problem({ [a]: [{ ...e, mask: 63 }] }));
  const n = buildCityRoad(w, {}, [a, b], 25).next;
  assert.ok(route(n, a, b, 0).length && route(n, a, b, 5).length);
  assert.deepEqual(route(n, a, b, 2), []);
});
test("starter roads included in new scenarios, budget unchanged, stored games not mutated", () => {
  const w = generate(0, 128);
  for (const k of [0, 1, 2, 3]) {
    const p = prepareScenario(w, k);
    assert.ok(w.cities.every((c) => p.net[c.i]?.length));
    assert.equal(p.cash, k === 3 ? 6500 : k === 1 ? 8500 : 10000);
    assert.equal(urbanConstructionProblem(w, {}, p.net), "");
    if (k === 1 || k === 2)
      assert.ok(intercityCenters(w, roadComponents(p.net)).size >= 2);
  }
});

test("expanded capitals and planned neighbourhoods preserve connectivity, terrain, and road hierarchy", () => {
  for (const p of mapPresets)
    for (const seed of [0, 12, 731]) {
      const legacy = generate(seed, p.n),
        w = generate(seed, p.n, true);
      const cap = w.cities.filter((c) => c.capital);
      assert.equal(cap.length, 1);
      assert.ok(cap[0].pop >= 10000 && cap[0].pop < 13000);
      assert.deepEqual(
        w.cities.map((c) => c.i),
        legacy.cities.map((c) => c.i),
      );
      assert.deepEqual(generate(seed, p.n, true).t, w.t);
      assert.deepEqual(generate(seed, p.n, true).cities, w.cities);
      for (let i = 0; i < layer; i++)
        if ([4, 5, 7].includes(legacy.t[i]))
          assert.equal(w.t[i], legacy.t[i], "natural barriers unchanged");
      const n = initialUrbanNetwork(w),
        u = urbanTiles(w),
        comp = roadComponents(n);
      assert.equal(problem(n), "");
      assert.equal(upkeep(n), 0);
      assert.equal(urbanConstructionProblem(w, {}, n), "");
      assert.equal(intercityCenters(w, comp).size, 0);
      const keys = Object.keys(n).map(Number);
      let capitalSize = 0,
        normalMax = 0;
      for (const c of w.cities) {
        const local = keys.filter((i) => dist(c.i, i) <= (c.capital ? 11 : 6));
        const crossings = local.flatMap((i) =>
          n[i].filter((e) => e.cross).map((e) => [i, e]),
        );
        assert.ok(crossings.length > 0, c.name);
        for (const [i, e] of crossings) {
          assert.equal(e.type, 2);
          assert.ok(e.sidewalk && n[i].length >= 3);
          assert.ok(route(n, i, e.to, 5).length > 1);
        }
        assert.ok(local.every((i) => comp.get(i) === comp.get(c.i)));
        assert.ok(local.some((i) => n[i].some((e) => e.type === 25)));
        if (c.capital) {
          capitalSize = local.length;
          assert.ok(local.some((i) => dist(c.i, i) >= 7));
          assert.ok(local.length <= 36, "capital has a compact pair of avenues");
          const expandedTile = local.find((i) => dist(i, c.i) > 6);
          assert.ok(u.has(expandedTile));
          const edge = n[expandedTile][0];
          assert.match(
            buildCityRoad(w, n, [expandedTile, edge.to], 24).error,
            /Dentro de la ciudad/,
          );
        } else {
          assert.ok(local.length <= 16, "town leaves space for player-built roads");
          normalMax = Math.max(normalMax, local.length);
        }
      }
      assert.ok(
        capitalSize >= 1.6 * normalMax,
        "capital remains noticeably larger than the largest normal town",
      );
      assert.ok(keys.length <= w.cities.length * 16 + 36, "sparse bounded startup network");
    }
});

test("city junctions with pedestrian-priority streets support ordinary roundabouts, preserving road types and restrictions", () => {
  for (const seed of [0, 12, 731]) {
    const w=generate(seed,128,true), n=initialUrbanNetwork(w);
    const mixed=Object.keys(n).map(Number).find(i => n[i].length>=3 &&
      n[i].some(e=>e.type===25) && n[i].some(e=>e.type===2));
    assert.ok(mixed !== undefined);
    const before=n[mixed].map(e=>({...e}));
    for (const lanes of [1,2]) {
      const result=ring(n,mixed,lanes,1,false,w);
      assert.equal(result.error,"");
      assert.equal(problem(result.next),"");
      assert.equal(urbanConstructionProblem(w,n,result.next),"");
      assert.ok(result.total>=300);
      assert.equal(result.next[mixed].length,before.length);
      for (let k=0;k<before.length;k++) {
        const e=result.next[mixed][k], old=before[k];
        assert.equal(e.type,old.type);
        assert.equal(e.lanes,old.lanes);
        assert.equal(e.speed,old.speed);
        assert.equal(e.cross,old.cross);
        assert.equal(e.ring,lanes);
        assert.equal(normalize({...e}).ring,lanes);
        if (e.type===25) {
          assert.equal(laneOK(e,0,2),false);
          assert.equal(laneOK(e,0,5),true);
        }
        assert.equal(result.next[e.to].find(f=>f.to===mixed).approach,2);
      }
    }
    const blocked={...w,t:w.t.slice()};
    blocked.t[mixed]=7;
    assert.ok(ring(n,mixed,1,1,false,blocked).error);
    const invalid=Object.keys(n).map(Number).find(i=>!n[i].some(e=>e.ring)&&n[i].length===1);
    assert.ok(ring(n,invalid,1,1,false,w).error);
    const one=ring(n,mixed,1,1,false,w);
    const removed=ring(one.next,mixed,0,1,false,w);
    assert.equal(removed.error,"");
    assert.ok(removed.next[mixed].every(e=>!e.ring));
    assert.deepEqual(n[mixed],before,"original graph unchanged");
  }
});

test("isolated cities produce bounded routed local traffic without granting intercity completion rewards", () => {
  for (const size of [128,480])
    for (const seed of [0,12,731]) {
      const w=generate(seed,size,true), n=initialUrbanNetwork(w), s=new Sim(w,n,false,initial());
      s.state.region.nextFacility=Infinity;
      const cap=w.cities.find(c=>c.capital);
      assert.equal(s.intercity.size,0);
      assert.ok(s.localNodes.has(cap.i));
      const modes=new Set(), origins=new Set();
      for (let k=0;k<1600;k++) {
        s.step(1);
        // Inspect every twentieth tick rather than performing repeated scans per lane.
        if (k%20) continue;
        const counts=new Map();
        for (const a of s.state.cars.filter(a=>a.localCity!==undefined)) {
          const town=w.cities.find(c=>c.i===a.localCity);
          modes.add(a.v); origins.add(town.i);
          assert.ok(a.p.length>=3);
          assert.equal(new Set(a.p).size,a.p.length);
          assert.ok(a.p.every(i=>dist(i,town.i)<=(town.capital?11:6)));
          const e=n[a.p[a.k]].find(e=>e.to===a.p[a.k+1]);
          assert.ok(e && laneOK(e,Math.max(0,a.l),a.v));
          if (a.v===5) assert.ok(walkable(e));
          counts.set(town.i,(counts.get(town.i)??0)+1);
          assert.ok(counts.get(town.i)<=Math.min(24,Math.max(3,Math.ceil(town.pop/750))));
        }
      }
      assert.equal(s.state.done,0);
      assert.equal(s.state.weekly,0);
      assert.equal(s.state.wins,0);
      assert.equal(s.state.served.length,0);
      assert.ok(s.state.localCompleted>0);
      assert.ok(modes.has(0) && modes.has(4) && modes.has(5));
      assert.ok(origins.size>=2);
      // A city can continue from a save without creating invalid or duplicate trips.
      const copy=JSON.parse(JSON.stringify(s.state));
      const restored=new Sim(w,n,false,copy);
      assert.equal(restored.state.localCompleted,s.state.localCompleted);
      restored.step(1);
      assert.equal(new Set(restored.state.cars.map(a=>a.id)).size,restored.state.cars.length);
      const old=initial(); delete old.localDue; delete old.localCompleted;
      const migrated=new Sim(w,n,true,old);
      assert.equal(migrated.state.localDue,0);
      assert.equal(migrated.state.localCompleted,0);
      // A closed first link is never used for a fresh local trip.
      const city=cap.i;
      for (const [i,es] of Object.entries(s.localNetworks.get(city)))
        for (const e of es) s.blocked[pair(+i,e.to)]=99;
      assert.deepEqual(s.localPath(city,...s.localNodes.get(city).slice(0,2),0),[]);
    }
});

test("city traffic respects a manually closed street, including pedestrian routes, and resumes when reopened",()=>{
  const w=generate(12,128,true), n=initialUrbanNetwork(w), s=new Sim(w,n,true);
  const city=w.cities[0].i, graph=s.localNetworks.get(city);
  const i=Object.keys(graph).map(Number).find(i=>graph[i].some(e=>e.type===2)), j=graph[i].find(e=>e.type===2).to;
  assert.ok(s.localPath(city,i,j,0).length>1);
  const localLinks=Object.entries(graph).flatMap(([a,es])=>es.filter(e=>+a<e.to).map(e=>[+a,e.to]));
  s.setRoadClosures(localLinks,true);
  assert.deepEqual(s.localPath(city,i,j,0),[]);
  assert.deepEqual(s.localPath(city,i,j,5),[]);
  for(let k=0;k<200;k++)s.step(1);
  assert.ok(s.state.cars.every(c=>c.localCity!==city));
  s.setRoadClosures(localLinks,false);
  assert.ok(s.localPath(city,i,j,0).length>1);
  assert.ok(s.localPath(city,i,j,5).length>1);
});
