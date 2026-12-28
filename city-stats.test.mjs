import test from "node:test";
import assert from "node:assert/strict";
import { initial, Sim } from "./sim.ts";
import { generate } from "./world.ts";
import { plan, build } from "./roads.ts";
import { migrate } from "./migration.ts";
import {
  cityTraffic,
  activeCityTraffic,
  citySummary,
  recordCityTraffic,
  total,
  cityConnections,
} from "./city-stats.ts";

test("city stats aggregate genuine trips by origin, arrival and mode, excluding rescue vehicles", () => {
  const ledger = cityTraffic(42);
  const city = 100,
    district = 101,
    other = 102;
  const facilities = [{ i: district, city, kind: 3 }];
  recordCityTraffic(ledger, city, 0, "started");
  recordCityTraffic(ledger, district, 4, "started");
  recordCityTraffic(ledger, district, 4, "finished");
  recordCityTraffic(ledger, district, 5, "refused");
  recordCityTraffic(ledger, city, 2, "arrived");
  recordCityTraffic(ledger, other, 3, "started");
  recordCityTraffic(ledger, city, 7, "started");
  const live = activeCityTraffic(
    [
      { v: 0, origin: city, p: [city, other] },
      { v: 4, origin: district, p: [district, other] },
      { v: 5, p: [city, other] },
      { v: 6, rescue: 1, p: [city, other] },
      { v: 0, p: [other, city] },
    ],
    45,
  );
  const s = citySummary(city, facilities, ledger, live, {
    [city + "-" + other]: 7,
    [district + "-" + city]: 2,
    [other + "-" + city]: 1,
  });
  assert.equal(s.requested, 3);
  assert.equal(s.completed, 1);
  assert.equal(s.missed, 1);
  assert.equal(s.drivers, 1);
  assert.equal(s.cyclists, 1);
  assert.equal(s.walkers, 1);
  assert.equal(total(s.arrived), 1);
  assert.equal(s.historic, 9);
  assert.deepEqual(s.destinations, [
    [other, 7],
    [city, 2],
  ]);
  assert.equal(ledger.since, 42);
  assert.equal(live.time, 45);
});

test("actual simulation records departures, demand, completions, arrivals and interrupted trips", () => {
  const w = generate(0, 128);
  const state = initial();
  state.region.nextFacility = Infinity;
  let a = w.cities[0].i,
    b = w.cities[1].i;
  const net = build(w, {}, plan(w, a, b, 5), 5).next;
  const s = new Sim(w, net, true, state);
  assert.ok(cityConnections(net, a) > 0);
  for (let k = 0; k < 2000; k++) s.step(1);
  const rows = Object.values(state.cityTraffic.sites);
  const started = rows.reduce((n, r) => n + total(r.started), 0),
    refused = rows.reduce((n, r) => n + total(r.refused), 0),
    completed = rows.reduce((n, r) => n + total(r.finished), 0),
    arrived = rows.reduce((n, r) => n + total(r.arrived), 0);
  assert.ok(started > 0 && refused > 0 && completed > 0);
  assert.equal(completed, arrived);
  assert.equal(completed, state.done + state.localCompleted);
  assert.equal(
    started,
    completed + s.state.cars.filter((c) => !c.rescue).length,
  );
  const before = s.state.cars.filter((c) => !c.rescue).length;
  s.edit({}, 0);
  let interrupted = Object.values(state.cityTraffic.sites).reduce(
    (n, r) => n + total(r.cancelled),
    0,
  );
  assert.equal(interrupted, before);
  assert.equal(cityConnections({}, a), 0);
});

test("old save starts detailed telemetry at current time and preserves historical flows", () => {
  const state = initial();
  state.time = 750;
  state.region.flows = { "1-2": 20 };
  delete state.cityTraffic;
  const result = migrate({ version: 2, state, net: {} });
  assert.deepEqual(result.state.cityTraffic, cityTraffic(750));
  assert.equal(result.state.region.flows["1-2"], 20);
  recordCityTraffic(result.state.cityTraffic, 1, 0, "started");
  assert.equal(migrate(result).state.cityTraffic.sites[1].started[0], 1);
});
