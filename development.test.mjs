import test from "node:test";
import assert from "node:assert/strict";
import { Sim, initial } from "./sim.ts";
import { generate, dist } from "./world.ts";
import { build, plan } from "./roads.ts";
import { regionalTick, addFacility, refreshFacilities } from "./region.ts";
import {
  cityDevelopment,
  developmentKinds,
  siteTrip,
  siteWeight,
  recordRegionalTrip,
  checkConnectionMissions,
  projectRewards,
} from "./development.ts";
import { migrate } from "./migration.ts";

test("new districts follow genuine population growth and never appear on roads or overlap cities", () => {
  const w = generate(14, 128),
    s = new Sim(w, {}, true);
  s.state.region.nextFacility = Infinity;
  regionalTick(s, 0.05);
  const city = w.cities[0],
    base = city.pop;
  s.state.time = 30;
  regionalTick(s, 0.05);
  assert.equal(
    s.state.region.facilities.filter(
      (f) => f.kind === developmentKinds.hospital,
    ).length,
    1,
  );
  assert.equal(
    s.state.region.facilities.filter(
      (f) => f.kind === developmentKinds.neighborhood,
    ).length,
    0,
  );
  city.pop = Math.ceil(base * 1.05);
  s.state.time = 60;
  regionalTick(s, 0.05);
  city.pop = Math.ceil(base * 1.11);
  s.state.time = 90;
  regionalTick(s, 0.05);
  const sites = s.state.region.facilities;
  const n = sites.find((f) => f.kind === developmentKinds.neighborhood);
  const p = sites.find((f) => f.kind === developmentKinds.industry);
  assert.ok(n && p);
  assert.equal(n.city, city.i);
  assert.equal(p.city, city.i);
  assert.ok(dist(n.i, city.i) <= 10 && dist(p.i, city.i) <= 10);
  assert.ok(n.i !== p.i && n.i !== city.i && p.i !== city.i);
  assert.ok(
    sites.every(
      (f) =>
        !s.net[f.i] &&
        w.t[f.i] <= 2 &&
        w.cities.every((c) => dist(c.i, f.i) >= 4),
    ),
  );
  s.state.time = 102;
  regionalTick(s, 0.05);
  assert.equal(sites.filter((f) => f.kind >= 3).length, 3);
  assert.ok(siteWeight(n, 20, 60) > siteWeight(n, 0, 60));
});

test("districts and hospital originate real car, freight and return journeys after legal connection", () => {
  const w = generate(0, 128),
    state = initial(),
    city = w.cities[0];
  const r = state.region;
  const n = addFacility(w, {}, r, 0, 3, city.i);
  const p = addFacility(w, {}, r, 0, 4, city.i);
  const h = addFacility(w, {}, r, 0, 5, city.i);
  assert.ok(n && p && h);
  r.development.hospital = h.i;
  r.nextFacility = Infinity;
  const s = new Sim(w, {}, true, state);
  refreshFacilities(s);
  assert.ok([n, p, h].every((f) => !f.connected));
  let net = {};
  for (const f of [n, p, h])
    net = build(w, net, plan(w, city.i, f.i, 5), 5).next;
  s.edit(net, 0);
  assert.ok([n, p, h].every((f) => f.connected));
  assert.equal(siteTrip(n, w, 37, 0, 60).origin, n.i);
  assert.equal(siteTrip(p, w, 37, 0, 60).v, 2);
  assert.equal(siteTrip(h, w, 37, 0, 60).v, 0);
  for (let k = 0; k < 5000; k++) s.step(1);
  assert.ok(
    n.visits > 0 && p.visits > 0 && h.visits > 0,
    JSON.stringify([n.visits, p.visits, h.visits]),
  );
  const flows = r.flows;
  assert.ok(Object.keys(flows).some((k) => k.startsWith(n.i + "-")));
  assert.ok(Object.keys(flows).some((k) => k.endsWith("-" + n.i)));
  assert.ok(Object.keys(flows).some((k) => k.endsWith("-" + p.i)));
  assert.ok(Object.keys(flows).some((k) => k.startsWith(p.i + "-")));
  assert.ok(Object.keys(flows).some((k) => k.endsWith("-" + h.i)));
  assert.ok(Object.keys(flows).some((k) => k.startsWith(h.i + "-")));
  assert.equal(state.region.development.grants, 0);
  s.edit({}, 0);
  assert.ok([n, p, h].every((f) => !f.connected));
});

test("hospital and connectivity grants require live legal links and completed visits; pay once", () => {
  const w = generate(0, 128),
    s = new Sim(w, {}, false),
    r = s.state.region;
  r.facilities = [0, 1, 3, 5].map((kind, i) => ({
    i: 1000 + i,
    kind,
    name: "Test",
    created: 0,
    connected: false,
    city: w.cities[0].i,
    visits: kind === 5 ? 6 : 3,
  }));
  r.development.hospital = 1003;
  const cash = s.state.cash;
  checkConnectionMissions(s);
  assert.equal(s.state.cash, cash);
  r.facilities.forEach((f) => (f.connected = true));
  checkConnectionMissions(s);
  assert.equal(
    s.state.cash,
    cash + projectRewards.connection + projectRewards.hospital,
  );
  const earned = s.state.earned;
  checkConnectionMissions(s);
  assert.equal(s.state.earned, earned);
});

test("traffic funding measures same completed trip samples and does not reward repeated payout or pre-existing cars", () => {
  const w = generate(0, 128),
    s = new Sim(w, {}, false);
  const a = w.cities[0].i,
    b = w.cities[1].i,
    c = w.cities[2].i,
    cash = s.state.cash;
  for (let k = 0; k < 12; k++) {
    s.state.time = 100 + k;
    recordRegionalTrip(s, a, b, 0, s.state.time - 20, 5);
  }
  const d = s.state.region.development;
  assert.ok(d.travel && d.congestion);
  for (let k = 0; k < 12; k++) {
    s.state.time = 200 + k;
    recordRegionalTrip(s, a, b, 0, 99, 1);
    recordRegionalTrip(s, a, c, 0, 180, 1);
    recordRegionalTrip(s, a, b, 2, 180, 1);
  }
  assert.equal(d.travel.after.n, 0);
  assert.equal(d.congestion.after.n, 0);
  for (let k = 0; k < 12; k++) {
    s.state.time = 300 + k;
    recordRegionalTrip(s, a, b, 0, s.state.time - 15, 2);
  }
  assert.equal(
    s.state.cash,
    cash + projectRewards.travel + projectRewards.congestion,
  );
  assert.equal(d.travel.won, true);
  assert.equal(d.congestion.won, true);
  recordRegionalTrip(s, a, b, 0, 300, 0);
  assert.equal(
    s.state.cash,
    cash + projectRewards.travel + projectRewards.congestion,
  );
});

test("old saves obtain development defaults without losing regional metrics", () => {
  const state = initial();
  delete state.region.development;
  state.region.servedFacilities = 4;
  const saved = migrate({ version: 2, state, net: {} });
  assert.deepEqual(saved.state.region.development, cityDevelopment());
  assert.equal(saved.state.region.servedFacilities, 4);
});
