import { initialUrbanNetwork } from "./urban.ts";
import { cfg as c } from "./config.ts";
import { id, X, Y, dist, rand, mapBudget, cityRadius, type World } from "./world.ts";
import type { Net } from "./roads.ts";
import { generatedCorridor } from "./generated-roads.ts";
import type { Sim } from "./sim.ts";
import {
  cityDevelopment,
  develop,
  freight,
  urbanSite,
  checkConnectionMissions,
} from "./development.ts";

export const facilityNames = [
  "Estación de servicio",
  "Área de descanso",
  "Centro logístico",
  "Barrio residencial",
  "Polígono industrial",
  "Hospital",
] as const;
export type Facility = {
  i: number;
  kind: number;
  name: string;
  created: number;
  visits: number;
  connected: boolean;
  city: number;
};
export type TrafficSnapshot = {
  time: number;
  done: number;
  delay: number;
  seconds: number;
  miss: number;
};
export const scenarioNames = [
  "Fundar una región",
  "Red saturada",
  "Corredor logístico",
  "Presupuesto ajustado",
] as const;
export const scenarioDescriptions = [
  "Une ciudades desde cero y desarrolla la región.",
  "Una conexión lenta entre dos ciudades. Mejora la fluidez sin agotar el presupuesto.",
  "Red inicial y centro logístico pendiente de acceso. Completa 15 viajes hacia él.",
  "Conecta al menos tres ciudades con un presupuesto inicial reducido.",
];
export const regional = () => ({
  facilities: [] as Facility[],
  development: cityDevelopment(),
  nextFacility: 45,
  facilityDue: 0,
  tier: 0,
  completedDelay: 0,
  event: null as null | { city: number; until: number; label: string },
  nextEvent: 110,
  returns: [] as { from: number; to: number; v: number; ready: number }[],
  tollIncome: 0,
  tollTrips: 0,
  baseline: null as TrafficSnapshot | null,
  scenarioBaseline: null as TrafficSnapshot | null,
  scenarioReference: null as TrafficSnapshot | null,
  comparison: null as TrafficSnapshot | null,
  scenario: 0,
  scenarioWon: false,
  deliveries: 0,
  flows: {} as Record<string, number>,
  servedFacilities: 0,
});
export type Regional = ReturnType<typeof regional>;
export function snapshot(sim: Sim): TrafficSnapshot {
  const s = sim.state;
  return {
    time: s.time,
    done: s.done,
    delay: s.region.completedDelay,
    seconds: s.seconds,
    miss: s.miss,
  };
}
export function comparison(a: TrafficSnapshot, b: TrafficSnapshot) {
  const trips = Math.max(0, b.done - a.done);
  return {
    trips,
    seconds: trips ? (b.seconds - a.seconds) / trips : 0,
    delay: trips ? (b.delay - a.delay) / trips : 0,
    missed: Math.max(0, b.miss - a.miss),
  };
}
export function demandForCity(type: number, time: number) {
  const h = (((time * 7) / c.week) * 24) % 24;
  const peak = (center: number, width: number) =>
    Math.max(0, 1 - Math.abs(h - center) / width);
  const peaks = [
    [8, 18],
    [12, 18],
    [7, 15],
    [8, 14],
    [6, 16],
  ][type % 5];
  return 0.6 + 1.6 * Math.max(...peaks.map((x) => peak(x, 3)));
}
export function addFacility(
  w: World,
  net: Net,
  r: Regional,
  time: number,
  chosen?: number,
  parent?: number,
) {
  const regular = r.facilities.filter((f) => !urbanSite(f.kind));
  if (
    (chosen === undefined || !urbanSite(chosen)) &&
    regular.length >= Math.min(24, Math.max(4, Math.floor(w.cities.length / 2)))
  )
    return null;
  if (!w.cities.length) return null;
  const idx = r.facilities.length;
  const kind = chosen ?? regular.length % 3;
  const cities = w.cities
    .slice()
    .sort((a, b) => Number(!!net[b.i]) - Number(!!net[a.i]));
  const city =
    parent === undefined
      ? cities[idx % cities.length]
      : cities.find((c) => c.i === parent);
  if (!city) return null;
  const roads = Object.keys(net)
    .map(Number)
    .filter(
      (x) => X(x) < w.n && Y(x) < w.n && x < 262144 && dist(x, city.i) < 14,
    );
  const industry=kind===4, urbanRadius=cityRadius(city);
  let candidate = -1;
  for (let k = 0; k < 700; k++) {
    const radius = industry ?
      urbanRadius+2+Math.floor(rand(w.seed+idx*191+k*11)*6) :
      4 + Math.floor(rand(w.seed + idx * 191 + k * 11) * 7);
    const x =
      X(city.i) +
      Math.round((rand(w.seed + k * 53 + idx * 7) - 0.5) * radius * 2);
    const y =
      Y(city.i) +
      Math.round((rand(w.seed + k * 87 + idx * 13) - 0.5) * radius * 2);
    if (x < 2 || y < 2 || x >= w.n - 2 || y >= w.n - 2) continue;
    const i = id(x, y);
    if (
      w.t[i] > 2 ||
      net[i] ||
      w.cities.some((a) => dist(a.i, i) < 4) ||
      (industry && (dist(city.i,i)<=urbanRadius || dist(city.i,i)>urbanRadius+7 ||
        w.cities.some(a=>dist(a.i,i)<=cityRadius(a)))) ||
      (!industry && urbanSite(kind) && dist(city.i, i) > 10) ||
      r.facilities.some((f) => dist(f.i, i) < (urbanSite(kind) ? 3 : 5))
    )
      continue;
    if (roads.length && !roads.some((a) => dist(a, i) <= (industry?7:5)) && k < 500)
      continue;
    candidate = i;
    break;
  }
  if (candidate < 0) return null;
  const f: Facility = {
    i: candidate,
    kind,
    name: facilityNames[kind] + " " + city.name,
    created: time,
    visits: 0,
    connected: false,
    city: city.i,
  };
  r.facilities.push(f);
  return f;
}
export function refreshFacilities(sim: Sim) {
  const r = sim.state.region;
  for (const f of r.facilities) {
    const cities = sim.w.cities
      .filter((a) => sim.net[a.i]?.length)
      .sort((a, b) => dist(a.i, f.i) - dist(b.i, f.i));
    const v = freight(f.kind) ? 2 : 0;
    f.connected = false;
    if (!sim.net[f.i]?.some((e) => e.access && e.lanes && e.mask & (1 << v)))
      continue;
    for (const city of urbanSite(f.kind)
      ? cities.filter((c) => c.i === f.city)
      : cities.slice(0, 6)) {
      if (
        sim.path(city.i, f.i, v).length > 1 &&
        sim.path(f.i, city.i, v).length > 1
      ) {
        f.city = city.i;
        f.connected = true;
        break;
      }
    }
  }
}
export function regionalTick(sim: Sim, dt: number) {
  const s = sim.state,
    r = s.region,
    t = s.time;
  const n = r.facilities.length;
  develop(sim, (kind, city) => addFacility(sim.w, sim.net, r, t, kind, city));
  if (r.facilities.length !== n) refreshFacilities(sim);
  if (Math.floor(t) !== Math.floor(t - dt)) checkConnectionMissions(sim);
  if (t >= r.nextFacility) {
    addFacility(sim.w, sim.net, r, t);
    r.nextFacility = t + 95;
    refreshFacilities(sim);
  }
  if (r.event && t >= r.event.until) r.event = null;
  if (t >= r.nextEvent) {
    const cities = sim.w.cities.filter((a) => sim.intercity.has(a.i));
    if (cities.length > 1) {
      const city =
        cities[
          Math.floor(rand(sim.w.seed + Math.floor(t) * 17) * cities.length)
        ];
      r.event = {
        city: city.i,
        until: t + 38,
        label: ["Feria local", "Fin de semana comercial", "Festival regional"][
          Math.floor(rand(city.i + Math.floor(t)) * 3)
        ],
      };
    }
    r.nextEvent = t + 145;
  }
  if (Math.floor(t / 30) !== Math.floor((t - dt) / 30)) refreshFacilities(sim);
  // Dwell time is spent outside traffic; returning visitors re-enter through legal roads.
  r.returns = r.returns.filter(
    (x) => sim.net[x.from] && sim.net[x.to] && t - x.ready < 120,
  );
  if (r.scenario === 1 && !r.scenarioBaseline && s.done >= 10)
    r.scenarioBaseline = snapshot(sim);
  if (
    r.scenario === 1 &&
    r.scenarioBaseline &&
    !r.scenarioReference &&
    s.done - r.scenarioBaseline.done >= 10
  ) {
    // Capture the first full sample as reference, then compare subsequent samples.
    r.scenarioReference = snapshot(sim);
  }
  if (r.baseline && !r.comparison && s.done - r.baseline.done >= 10)
    r.comparison = snapshot(sim);
  if (!r.scenarioWon && r.scenario) {
    const base = r.scenarioBaseline,
      before = r.scenarioReference;
    const first = base && before ? comparison(base, before) : null,
      after = before ? comparison(before, snapshot(sim)) : null;
    const won =
      r.scenario === 1
        ? !!(
            first &&
            after &&
            after.trips >= 10 &&
            after.seconds <= first.seconds * 0.9 &&
            after.missed <= first.missed
          )
        : r.scenario === 2
          ? r.deliveries >= 15
          : sim.w.cities.filter((a) => s.served.includes(a.i)).length >= 3;
    if (won) {
      r.scenarioWon = true;
      r.tier = Math.min(2, r.tier + 1);
      if (!sim.free) {
        s.cash += 2000;
        s.earned += 2000;
      }
    }
  }
}
export function prepareScenario(w: World, scenario: number) {
  let net: Net = initialUrbanNetwork(w);
  if (scenario === 1 || scenario === 2) {
    const a = w.cities[0],
      b = w.cities
        .slice(1)
        .sort((a, b) => dist(a.i, w.cities[0].i) - dist(b.i, w.cities[0].i))[0];
    const generated = generatedCorridor(w,net,a.i,b.i,19);
    const p = generated.path;
    net = generated.net;
    if (scenario === 1) {
      // A low-speed bottleneck with a signal creates a useful starting challenge.
      for (
        let k = Math.floor(p.length / 3);
        k < Math.floor((p.length * 2) / 3);
        k++
      ) {
        for (const [i, j] of [
          [p[k], p[k + 1]],
          [p[k + 1], p[k]],
        ]) {
          const e = net[i]?.find((e) => e.to === j);
          if (e) e.speed = 30;
        }
      }
    }
  }
  const r = regional();
  r.scenario = scenario;
  if (scenario === 2) addFacility(w, net, r, 0, 2);
  return {
    net,
    region: r,
    cash: Math.round(
      mapBudget(w.n) * (scenario === 3 ? 0.65 : scenario === 1 ? 0.85 : 1),
    ),
    demand: scenario === 1 ? 2 : 1,
  };
}
