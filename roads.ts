import { verticalAlignment, verticalTrace } from "./vertical-roads.ts";
import { turnAngle } from "./geometry.ts";
import { cityRoadType, urbanTiles, urbanRestriction, PEDESTRIAN_STREET } from "./urban-zones.ts";
import { isMotorway } from "./config.ts";
import { equipmentDefaults, variableCap, guidanceFactor } from "./equipment.ts";
import {
  roadProfile,
  conventionalClass,
  surfaceSlope,
  extraWeatherSpeed,
  loadDelay,
  wearSpeedFactor,
} from "./road-classes.ts";
import { advanced, laneOK, key as roadKey, pair } from "./mobility.ts";
import { cfg as c } from "./config.ts";
import { type World, layer, near, dist, X, Y, Heap } from "./world.ts";
export const defaults = (type: number) => ({
  ...advanced(),
  ...equipmentDefaults(),
  type,
  lanes: c.lanes[type],
  speed: c.speed[type],
  mask: [8, 9, 10, 6, 15, 23, 24, 25].includes(type)
    ? (
        { 8: 32, 9: 16, 10: 8, 6: 15, 15: 15, 23: 15, 24: 15, 25: 51 } as Record<
          number,
          number
        >
      )[type]
    : [0, 2, 16].includes(type)
      ? 63
      : 31,
  ban: 0,
  rule: 0,
  approach: -1, // control of this incoming arm at its destination; -1 = legacy
  raised: false,
  school: false,
  green: 5,
  red: 5,
  access: ![6, 17, 18, 23, 24].includes(type),
  parking: type === 0,
  sidewalk: [0, 2, 16, 25].includes(type),
  median: [4, 6, 18, 23, 24].includes(type),
  bump: false,
  radar: false,
  barrier: false,
  overpass: false,
  cross: false,
  turn: false,
  exclusive: -1,
  auto: true,
  toll: 0, // optional, including on an autopista; never charge automatically per hex
});
export type Rules = ReturnType<typeof defaults>;
export type Edge = Rules & { to: number; paid: number; ground: number; straightX?: number };
export type Net = Record<number, Edge[]>;
export function kind(type: number, t: number) {
  return (t === 4 || t === 5) && type !== 12 && type !== 13 ? 11 : type;
}
export function cost(type: number, t: number) {
  let k = isMotorway(type) || type === 15 ? type : kind(type, t);
  return Math.round(c.price[k] * (k === 12 || k === 13 ? 1 : c.factor[t]));
}
export function plan(
  w: World,
  start: number,
  end: number,
  type: number,
  cheap = false,
  zoning = false,
) {
  const cells = zoning ? urbanTiles(w) : undefined;
  if (w.t[start] === 7 || w.t[end] === 7) return [];
  if (cells && (cityRoadType(w,cells,start,start,type) === null || cityRoadType(w,cells,end,end,type) === null)) return [];
  if (start === end) return [start];
  let heap = new Heap(),
    g = new Map([[start, 0]]),
    prev = new Map<number, number>();
  heap.push([0, start, 0]);
  while (heap.a.length) {
    let [, i, d] = heap.pop();
    if (i === end) {
      let p = [i];
      while (i !== start) {
        i = prev.get(i)!;
        p.push(i);
      }
      return p.reverse();
    }
    if (d !== g.get(i)) continue;
    for (let j of near(i)) {
      if (j < 0 || X(j) >= w.n || Y(j) >= w.n || w.t[j] === 7) continue;
      const actual = cells ? cityRoadType(w,cells,i,j,type) : type;
      if (actual === null) continue;
      let a =
        d + (cheap ? cost(actual, w.t[j]) : 1 + cost(actual, w.t[j]) * 0.00001);
      if (a < (g.get(j) ?? Infinity)) {
        g.set(j, a);
        prev.set(j, i);
        heap.push([
          a + dist(j, end) * (cheap ? Math.min(c.price[type], ...(zoning ? [c.price[2]] : []), 600) : 1),
          j,
          a,
        ]);
      }
    }
  }
  return [];
}
export function build(w: World, net: Net, path: number[], type: number, zoning = false, straighten = false) {
  const straightX = straighten ? verticalAlignment(w,net,path,type) : undefined;
  const cells = zoning ? urbanTiles(w) : undefined;
  const effective = path.slice(1).map((v,a)=>cells ? cityRoadType(w,cells,path[a],v,type) : type);
  if (effective.some(k=>k===null)) return {next:net,total:0,time:0,special:0,urbanCount:0,error:urbanRestriction};
  const urbanCount = effective.filter(k=>k===2 && k!==type).length;
  let next = { ...net },
    total = 0,
    time = 0,
    special = 0,
    level = type === 12 ? layer : type === 13 ? 2 * layer : 0;
  function put(
    i: number,
    j: number,
    k: number,
    price: number,
    reverse: boolean,
    selected: number,
  ) {
    let edges = next[i] ?? [],
      old = edges.find((e) => e.to === j);
    if (old?.type === k && (![1, 15].includes(selected) || !!old.lanes !== reverse)) {
      if (straightX !== undefined && old.straightX !== straightX)
        next[i] = edges.map(a => a === old ? {...a, straightX} : a);
      return;
    }
    const e: Edge = { ...defaults(k), to: j, paid: price, ground: w.t[i % layer] };
    if (straightX !== undefined || old?.straightX !== undefined) e.straightX = straightX ?? old?.straightX;
    if (edges[0]?.ring) {
      e.ring = edges[0].ring;
      e.diameter = edges[0].diameter;
      e.turbo = edges[0].turbo;
    }
    if (next[j]?.[0]?.ring) e.approach = 2;
    if ((selected === 1 || selected === 15) && reverse) e.lanes = 0;
    total += price;
    next[i] = [...edges.filter((a) => a.to !== j), e];
  }
  for (let a = 1; a < path.length; a++) {
    let u = path[a - 1],
      v = path[a],
      i = u + (a > 1 ? level : 0),
      j = v + (a < path.length - 1 ? level : 0),
      t = w.t[v],
      selected = effective[a-1]!,
      k = isMotorway(selected) || selected === 15 ? selected : kind(selected, t);
    if ([11, 12, 13].includes(k)) special++;
    time += (3600 * c.km) / (c.speed[k] * surfaceSlope({ type: k, ground: t }));
    put(i, j, k, cost(selected, t), false, selected);
    put(j, i, k, a === 1 && !net[u] ? cost(selected, w.t[u]) : 0, true, selected);
  }
  return { next, total, time, special, urbanCount, error: "" };
}
export function upkeep(net: Net) {
  let sum = 0;
  for (let edges of Object.values(net))
    for (let e of edges)
      sum += e.paid * (e.ground === 6 ? 2 : 1) * roadProfile(e.type).upkeep;
  return Math.round(sum * c.maintenance);
}
export function side(i: number, j: number) {
  return near(i % layer).indexOf(j % layer);
}
export function limit(e: Edge, v: number, angle = 0) {
  return (
    Math.min(
      e.speed,
      e.school ? 30 : Infinity,
      c.speed[e.type],
      conventionalClass(e.type) ? c.conventional[v] : c.max[v],
      e.bump || e.raised ? 20 : 150,
      e.cross && !e.overpass ? 35 : 150,
      e.parking ? 40 : 150,
    ) *
    c.curve[angle] *
    surfaceSlope(e)
  );
}
export function walkable(e: Edge) {
  return !!(e.mask & 32) && (e.type === 8 || e.type === PEDESTRIAN_STREET || (e.sidewalk && !e.barrier));
}
export function route(
  net: Net,
  start: number,
  end: number,
  v: number,
  load: Record<string, number> = {},
  from = -1,
  blocked: Record<string, number> = {},
  weather = 0,
  condition: Record<string, {wear:number}> = {},
) {
  if (start === end) return [start];
  if (!net[start]?.length || !net[end]?.length) return [];
  // Admissible lower bound: the fastest possible hex travel, including the
  // maximum 8% guidance discount. Every other routing cost is non-negative.
  const lowerPerHex =
    (0.9 * 3600 * c.km) / Math.min(Math.max(...c.speed), c.max[v] ?? Infinity);
  const estimate = (i: number) => dist(i, end) * lowerPerHex;
  let heap = new Heap(),
    prev = new Map<number, number>(),
    g = new Map<number, number>(),
    key = start * 7 + (from < 0 ? 6 : side(start, from));
  heap.push([estimate(start), key, 0]);
  g.set(key, 0);
  while (heap.a.length) {
    let [, k, d] = heap.pop(),
      i = Math.floor(k / 7),
      entry = k % 7;
    if (i === end) {
      let p = [i];
      while (prev.has(k)) {
        k = prev.get(k)!;
        p.push(Math.floor(k / 7));
      }
      return p.reverse();
    }
    if (g.get(k) !== d) continue;
    let incoming = net[i]?.find((e) => side(i, e.to) === entry);
    for (let e of net[i] ?? []) {
      let j = e.to,
        b = side(i, j);
      if (
        !e.lanes ||
        (blocked[pair(i, j)] ?? 0) >= e.lanes ||
        !Array.from({ length: e.lanes }, (_, m) => m).some(
          (m) => m >= (blocked[pair(i, j)] ?? 0) && laneOK(e, m, v),
        ) ||
        (incoming &&
          !net[incoming.to]?.some(
            (f) =>
              f.to === i &&
              Array.from({ length: f.lanes }, (_, m) => m).some((m) =>
                laneOK(f, m, v, b),
              ),
          )) ||
        (v === 5 && !walkable(e)) ||
        (v < 5 && e.exclusive >= 0 && e.lanes === 1 && e.exclusive !== v) ||
        (incoming &&
          (incoming.ban & (1 << b) ||
            ((incoming.median || incoming.barrier) && b === entry))) ||
        (v < 6 && (!e.access || e.barrier) && i === start && from < 0) ||
        (v < 6 &&
          !net[j]?.find((a) => a.to === i && !a.barrier)?.access &&
          j === end)
      )
        continue;
      let posted = 0;
      for (let m = blocked[pair(i, j)] || 0; m < e.lanes; m++)
        if (laneOK(e, m, v)) posted = Math.max(posted, e.limits[m] || e.speed);
      const approachRule = incoming
        ? (net[incoming.to]?.find((f) => f.to === i)?.approach ?? -1)
        : -1;
      let angle = incoming ? turnAngle(net, incoming.to, i, j) : 0,
        a =
          d +
          ((3600 * c.km) /
            (Math.min(
              posted,
              limit(e, v, angle) * extraWeatherSpeed(e.type, weather),
              variableCap(e, weather, load[roadKey(i, j)] || 0),
            ) * (v === 5 ? 1 : wearSpeedFactor(condition[roadKey(i,j)]?.wear ?? 0)))) *
            (v < 4 ? guidanceFactor(e, end) : 1) +
          (load[roadKey(i, j)] || 0) / (e.lanes - (blocked[pair(i, j)] || 0)) +
          loadDelay(e, load[roadKey(i, j)] || 0) +
          (blocked[pair(i, j)] || 0 ? 8 : 0) +
          (e.type === 7 && i !== start && j !== end ? 5 : 0) +
          (e.type === 16 && v < 4 && i !== start && j !== end ? 1.5 : 0) +
          (v < 4 && e.toll ? 1.6 + e.toll * 0.7 : 0) +
          (e.panel === 2 ||
          (e.panel === 1 && panelAlert(net, i, e, load, blocked))
            ? c.detour
            : 0) +
          (e.ring ? c.ringSeconds * (e.turbo ? 0.8 : 1) : 0) +
          ([0, 2, 0.35, e.red / 2][approachRule >= 0 ? approachRule : e.rule] ||
            0),
        h = j * 7 + side(j, i);
      if (a < (g.get(h) ?? Infinity)) {
        prev.set(h, k);
        g.set(h, a);
        heap.push([a + estimate(j), h, a]);
      }
    }
  }
  return [];
}
export function signal(
  e: Edge,
  i: number,
  time: number,
  net?: Net,
  load: Record<string, number> = {},
) {
  const axis = side(i, e.to) % 3;
  if (e.rule !== 3) return true;
  if (!e.auto || !net) {
    const g = e.auto ? 4 : e.green,
      r = e.auto ? 1 : e.red;
    return Math.floor((time / (g + r)) % 3) === axis && time % (g + r) < g;
  }
  // Fixed safe cycle and adaptive green windows, minimum green for every axis.
  // Use last occupancy snapshot for all approaches in this simulation step.
  const weights = [0, 0, 0];
  for (const a of net[i] ?? [])
    weights[side(i, a.to) % 3] += load[roadKey(a.to, i)] ?? 0;
  const sum = weights.reduce((x, y) => x + y, 0);
  const green = weights.map((w) => 3 + (sum ? (6 * w) / sum : 2));
  let phase = time % 18;
  for (let k = 0; k < 3; k++) {
    if (phase < green[k]) return axis === k;
    phase -= green[k];
    if (phase < 1) return false;
    phase -= 1;
  }
  return false;
}

// Follow the signed corridor up to the next junction.
export function panelAlert(
  net: Net,
  i: number,
  e: Edge,
  load: Record<string, number>,
  blocked: Record<string, number>,
) {
  for (let n = 0; n < 6; n++) {
    const j = e.to;
    if (blocked[pair(i, j)]) return 2;
    if ((load[roadKey(i, j)] || 0) > 2 * e.lanes) return 1;
    if (net[j]?.length !== 2) break;
    const next = net[j].find((f) => f.to !== i);
    if (!next) break;
    i = j;
    e = next;
  }
  return 0;
}

export const planCityRoad = (w: World,start:number,end:number,type:number,cheap=false,net:Net = {}) => {
  const straight = !cheap ? verticalTrace(w,net,start,end,type) : [];
  return straight.length ? straight : plan(w,start,end,type,cheap,true);
};
export const buildCityRoad = (w: World,net:Net,path:number[],type:number,straighten=true) => build(w,net,path,type,true,straighten);
