import { isMotorway } from "./config.ts";
import { variableCap } from "./equipment.ts";
import {
  conventionalClass,
  surfaceSlope,
  extraWeatherSpeed,
  directionalTraffic,
  recentVolume,
} from "./road-classes.ts";
import { cfg as c } from "./config.ts";
import { dist, layer, rand, type World } from "./world.ts";
import { limit, side, signal, type Edge, type Net } from "./roads.ts";
import type { Car } from "./sim.ts";
import type { Metric } from "./operations.ts";

export const safetyLedger = () => ({
  accidents: 0,
  losses: 0,
  exposure: 0,
  weeklyCrashes: 0,
  weeklyExposure: 0,
  previousRate: -1,
  previousExposure: 0,
  lastRate: -1,
  bonus: 0,
  lastCause: "",
  lastLoss: 0,
});
export const driverNames = ["Prudente", "Normal", "Imprudente"];
export function driver(id: number) {
  const x = rand(id * 41 + 733);
  return x < 0.25 ? 0 : x < 0.77 ? 1 : 2;
}
export function posted(e: Edge, lane = 0, weather = 0, load = 0) {
  return Math.min(
    e.speed,
    e.limits[Math.max(0, lane)] || Infinity,
    e.school ? 30 : Infinity,
    variableCap(e, weather, load),
  );
}
export function physical(e: Edge, v: number, angle = 0) {
  const motor = v < 4;
  return (
    Math.min(
      c.speed[e.type] * (motor ? 1.28 : 1),
      (conventionalClass(e.type) ? c.conventional[v] : c.max[v]) *
        (v === 0 ? 1.16 : v === 1 ? 1.08 : 1),
      e.bump || e.raised ? 20 : 150,
      e.cross && !e.overpass ? 35 : 150,
      e.parking ? 40 : 150,
    ) *
    c.curve[angle] *
    surfaceSlope(e)
  );
}
export function targetSpeed(a: Car, e: Edge, weather = 0, load = 0) {
  const legal = posted(e, a.l, weather, load);
  const weatherFactor = extraWeatherSpeed(e.type, weather);
  if (a.v >= 4 || a.rescue)
    return Math.min(limit(e, a.v), legal) * weatherFactor;
  const preference = (a.driveFactor ??= (() => {
    const p = driver(a.id);
    return p === 2 ? 1.12 + rand(a.id + 19) * 0.17 : p === 1 ? 1 : 0.94;
  })());
  if (e.radar) return Math.min(limit(e, a.v), legal * 0.97) * weatherFactor;
  return (
    Math.min(
      preference > 1 ? physical(e, a.v) : limit(e, a.v),
      legal * preference,
    ) * weatherFactor
  );
}
export function urbanTiles(w: World) {
  const cells = new Set<number>();
  for (const city of w.cities)
    for (let dy = -c.radius; dy <= c.radius; dy++)
      for (let dx = -c.radius; dx <= c.radius; dx++) {
        const i = city.i + dy * 512 + dx;
        if (dist(i, city.i) <= c.radius) cells.add(i);
      }
  return cells;
}
export function approach(net: Net, i: number, j: number, out?: Edge) {
  const incoming = net[i]?.find((e) => e.to === j);
  if (incoming && (incoming.approach ?? -1) >= 0)
    return { ...incoming, to: i, rule: incoming.approach };
  return out;
}
export function priorityRank(rule = 0) {
  return rule === 1 ? 3 : rule === 2 ? 2 : 1;
}
export function greenLight(
  net: Net,
  i: number,
  j: number,
  out: Edge,
  t: number,
  load: Record<string, number>,
  entry?: Edge,
) {
  const incoming = entry ?? net[i]?.find((e) => e.to === j);
  const rule = (incoming?.approach ?? -1) >= 0 ? incoming!.approach : out.rule;
  if (rule !== 3) return true;
  return signal(
    incoming?.approach === 3 ? { ...incoming, to: i, rule: 3 } : out,
    j,
    t,
    net,
    load,
  );
}
export function junctionVisibility(
  w: World,
  net: Net,
  i: number,
  j: number,
  urban: boolean,
  to?: number,
) {
  if (i >= layer || j >= layer) return 1;
  let x = 1;
  if (w.t[i] === 1 || w.t[j] === 1) x -= 0.25;
  if (w.t[i] === 2 || w.t[j] === 2 || w.t[i] === 3 || w.t[j] === 3) x -= 0.2;
  if (urban) x -= 0.18;
  if (to !== undefined && Math.abs(3 - Math.abs(side(j, i) - side(j, to))) >= 1)
    x -= 0.16;
  if ((net[j]?.length ?? 0) >= 4) x -= 0.1;
  return Math.max(0.25, x);
}
export function riskFactor(
  e: Edge,
  speed: number,
  urban: boolean,
  weather: number,
  wear: number,
  rule: number,
  visibility: number,
  crossing: boolean,
  gapRisk = 0,
  lane = 0,
  load = 0,
  daily = 0,
) {
  const traffic = directionalTraffic(e, load, daily);
  const excess = Math.max(0, speed - posted(e, lane, weather, load));
  const urbanRisk = urban ? Math.max(0, speed - 30) / 18 : 0;
  const junction = crossing
    ? (rule === 1 ? 0.15 : rule === 3 ? 0.25 : rule === 2 ? 1.45 : 1.8) *
      (2 - visibility)
    : 0;
  return Math.max(
    0.12,
    (0.25 +
      (speed / 90) ** 2 +
      excess / 8 +
      urbanRisk +
      junction +
      gapRisk +
      wear / 100 +
      weather * 0.55) *
      (e.bump || e.raised ? 0.45 : 1) *
      (e.radar ? 0.82 : 1) *
      (e.school ? 0.8 : 1) *
      (e.median ? 0.82 : 1) *
      (e.guardrail ? 0.72 : 1) *
      traffic.base *
      traffic.penalty,
  );
}
export function observations(m: Metric) {
  const count = m.speedSamples ?? 0;
  return {
    count,
    mean: count ? m.speedTotal! / count : 0,
    excess: count ? (100 * m.violations!) / count : 0,
    risk: count ? m.riskTotal! / count : 0,
    daily: recentVolume(m.flowRate),
  };
}
export function audit(
  w: World,
  net: Net,
  i: number,
  e: Edge,
  m: Metric | undefined,
  weather: number,
  urban: boolean,
) {
  const control = e.approach >= 0 ? e.approach : 0;
  const junction = (net[e.to]?.length ?? 0) > 2;
  const visibility = junctionVisibility(w, net, i, e.to, urban);
  const load = m?.lanes.reduce((sum, n) => sum + n, 0) ?? 0;
  const daily = recentVolume(m?.flowRate);
  const traffic = directionalTraffic(e, load, daily);
  const speed =
    m && observations(m).count
      ? observations(m).mean
      : Math.min(posted(e, 0, weather, load), physical(e, 0));
  const before = riskFactor(
    e,
    speed,
    urban,
    weather,
    m?.wear ?? 0,
    control,
    visibility,
    junction,
    0,
    0,
    load,
    daily,
  );
  const options: {
    label: string;
    saving: number;
    cost: number;
    patch: Partial<Edge>;
  }[] = [];
  const propose = (
    label: string,
    patch: Partial<Edge>,
    cost: number,
    newSpeed: number,
  ) => {
    const after = riskFactor(
      { ...e, ...patch },
      newSpeed,
      urban,
      weather,
      m?.wear ?? 0,
      patch.approach ?? control,
      visibility,
      junction,
      0,
      0,
      load,
      daily,
    );
    const saving = Math.max(0, Math.round((1 - after / before) * 100));
    if (saving > 0) options.push({ label, saving, cost, patch });
  };
  if (!e.radar && e.lanes && e.type !== 8 && e.type !== 9)
    propose(
      "Instalar radar",
      { radar: true },
      c.radarCost,
      Math.min(speed, posted(e, 0, weather, load) * 0.97),
    );
  if (
    urban &&
    e.speed > 30 &&
    !e.school &&
    !isMotorway(e.type) &&
    e.type !== 15
  )
    propose("Limitar a 30", { speed: 30 }, 0, Math.min(speed, 30));
  if (
    urban &&
    !e.bump &&
    !e.raised &&
    ![6, 8, 9, 12, 13, 15, 24].includes(e.type)
  )
    propose("Instalar badén", { bump: true }, c.bumpCost, Math.min(speed, 20));
  return {
    visibility,
    options: options.sort((a, b) => b.saving - a.saving),
    risk: before,
    traffic,
  };
}
export function settleSafety(
  s: {
    time: number;
    week: number;
    cash: number;
    earned: number;
    ops: { safety: ReturnType<typeof safetyLedger> };
  },
  free: boolean,
) {
  if (s.time < s.week * c.week) return;
  const a = s.ops.safety;
  if (a.weeklyExposure >= 100) {
    const rate = (1000 * a.weeklyCrashes) / a.weeklyExposure;
    if (
      !free &&
      a.previousRate >= 0 &&
      a.weeklyExposure >= Math.max(100, a.previousExposure * 0.6) &&
      rate <= a.previousRate * 0.8
    ) {
      s.cash += c.safetyBonus;
      s.earned += c.safetyBonus;
      a.bonus += c.safetyBonus;
    }
    a.lastRate = rate;
    a.previousRate = rate;
    a.previousExposure = a.weeklyExposure;
  }
  a.weeklyCrashes = 0;
  a.weeklyExposure = 0;
}

export function arms(net: Net, i: number) {
  return (net[i] ?? [])
    .map((out) => ({
      from: out.to,
      edge: net[out.to]?.find((e) => e.to === i),
    }))
    .filter(
      (a): a is { from: number; edge: Edge } =>
        !!a.edge &&
        !!a.edge.lanes &&
        ![6, 8, 9, 24].includes(a.edge.type) &&
        !a.edge.ring,
    );
}
export function configureJunction(
  net: Net,
  i: number,
  from: number,
  role: number,
) {
  const incoming = arms(net, i),
    next = { ...net };
  if (
    (role === 3 && incoming.some((a) => a.edge.type === 15)) ||
    !incoming.some((a) => a.from === from) ||
    incoming.length < 2
  )
    return { next: net, total: 0 };
  const anySignals = incoming.some((a) => a.edge.approach === 3);
  const oldSignal = anySignals || net[i]?.some((e) => e.rule === 3);
  for (const { from: j, edge } of incoming) {
    // When leaving traffic light mode all unspecific arms become yield.
    const value =
      role === 3
        ? 3
        : j === from
          ? role
          : anySignals
            ? 2
            : edge.approach >= 0
              ? edge.approach
              : 2;
    next[j] = next[j].map((e) =>
      e === edge ? { ...e, approach: value, auto: true } : e,
    );
  }
  next[i] = next[i].map((e) => ({ ...e, rule: 0 }));
  const total = role === 3 && !oldSignal ? c.signal : 0;
  if (total)
    next[from] = next[from].map((e) =>
      e.to === i ? { ...e, paid: e.paid + total } : e,
    );
  return { next, total };
}
