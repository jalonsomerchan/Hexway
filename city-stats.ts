import type { Car } from "./sim.ts";
import type { Facility } from "./region.ts";
import type { World } from "./world.ts";
import type { Net } from "./roads.ts";
import { laneOK } from "./mobility.ts";

export const modes = [
  "Coches",
  "Furgonetas",
  "Camiones",
  "Autobuses",
  "Bicicletas",
  "Peatones",
] as const;
const modeCounts = () => Array<number>(modes.length).fill(0);
export const counts = () => ({
  started: modeCounts(),
  refused: modeCounts(),
  finished: modeCounts(),
  arrived: modeCounts(),
  cancelled: modeCounts(),
});
export type Counts = ReturnType<typeof counts>;
export type CountKind = keyof Counts;
export const cityTraffic = (since = 0) => ({
  since,
  sites: {} as Record<number, Counts>,
});
export type CityTraffic = ReturnType<typeof cityTraffic>;
export function recordCityTraffic(
  ledger: CityTraffic,
  site: number,
  mode: number,
  kind: CountKind,
) {
  if (
    !Number.isInteger(site) ||
    site < 0 ||
    !Number.isInteger(mode) ||
    mode < 0 ||
    mode >= modes.length
  )
    return;
  const entry = (ledger.sites[site] ??= counts());
  entry[kind][mode]++;
}
export type CityActive = { time: number; sites: Record<number, number[]> };
export function activeCityTraffic(cars: Car[], time: number): CityActive {
  const sites: CityActive["sites"] = {};
  for (const car of cars) {
    if (car.rescue || car.v < 0 || car.v >= modes.length) continue;
    const i = car.localCity ?? car.origin ?? car.p[0];
    if (i === undefined || i < 0) continue;
    const a = (sites[i] ??= modeCounts());
    a[car.v]++;
  }
  return { time, sites };
}
export function citySites(city: number, facilities: Facility[]) {
  return new Set([
    city,
    ...facilities.filter((f) => f.city === city).map((f) => f.i),
  ]);
}
export const total = (a: number[]) => a.reduce((x, y) => x + y, 0);
export function citySummary(
  city: number,
  facilities: Facility[],
  ledger: CityTraffic,
  live: CityActive,
  flows: Record<string, number>,
) {
  const ids = citySites(city, facilities);
  const stats = counts(),
    active = modeCounts();
  for (const id of ids) {
    const row = ledger.sites[id];
    if (row)
      for (const kind of Object.keys(stats) as CountKind[])
        stats[kind].forEach((_, i) => (stats[kind][i] += row[kind][i] ?? 0));
    const a = live.sites[id];
    if (a) a.forEach((value, i) => (active[i] += value));
  }
  const destinations = new Map<number, number>();
  let historic = 0;
  for (const [k, v] of Object.entries(flows)) {
    const [from, to] = k.split("-").map(Number);
    if (!ids.has(from)) continue;
    historic += v;
    destinations.set(to, (destinations.get(to) ?? 0) + v);
  }
  return {
    ...stats,
    active,
    historic,
    destinations: [...destinations.entries()].sort((a, b) => b[1] - a[1]),
    requested: total(stats.started) + total(stats.refused),
    completed: total(stats.finished),
    missed: total(stats.refused),
    interrupted: total(stats.cancelled),
    vehicles: total(active.slice(0, 5)),
    drivers: total(active.slice(0, 4)),
    cyclists: active[4],
    walkers: active[5],
  };
}
export function cityConnections(net: Net, city: number) {
  return (net[city] ?? []).filter(
    (e) =>
      e.access &&
      e.lanes &&
      Array.from({ length: e.lanes }, (_, k) => k).some((k) => laneOK(e, k, 0)),
  ).length;
}
export function locationName(w: World, facilities: Facility[], id: number) {
  return (
    w.cities.find((c) => c.i === id)?.name ??
    facilities.find((f) => f.i === id)?.name ??
    "Cruce"
  );
}
