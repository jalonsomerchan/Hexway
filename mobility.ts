import { isMotorway } from "./config.ts";
import { cfg as c } from "./config.ts";
import type { Edge, Net } from "./roads.ts";
import { layer, near, type World, X, Y } from "./world.ts";
export const advanced = () => ({
  aux: 0,
  climb: false,
  turbo: false,
  passing: false,
  ring: 0,
  diameter: 1,
  panel: 0,
  zone: 63,
  delivery: false,
  rev: false,
  startHour: 7,
  endHour: 11,
  forward: true,
  limits: [] as number[],
  allowed: [] as number[],
  exits: [] as number[],
});
export function normalize(e: Edge) {
  if (isMotorway(e.type))
    Object.assign(e, {
      lanes: 2,
      median: true,
      rule: 0,
      approach: -1,
      raised: false,
      school: false,
      cross: false,
      access: false,
      sidewalk: false,
      parking: false,
      bump: false,
      ring: 0,
      climb: false,
      turbo: false,
      rev: false,
      mask: e.mask & 15,
    });
  if (e.type === 5) e.lanes = Math.max(1, Math.min(2, e.lanes));
  if (e.type === 15) e.mask &= 15;
  if (e.type === 20) e.lanes = Math.max(0, Math.min(1, e.lanes));
  if (e.type === 25) Object.assign(e,{lanes:Math.max(0,Math.min(1,e.lanes)),speed:Math.min(30,e.speed),mask:e.mask&51,passing:false,climb:false,median:false,rev:false,aux:0});
  if (
    e.climb &&
    (e.lanes !== 2 || ![3, 5, 17, 19, 22].includes(e.type) || e.rev)
  )
    e.climb = false;
  if (e.ring !== 2) e.turbo = false;
  return e;
}
export function problem(net: Net) {
  for (let es of Object.values(net)) {
    const highways = es.filter((a) => isMotorway(a.type));
    if (
      highways.length &&
      (highways.length > 2 || es.some((a) => ![6, 15, 24].includes(a.type)))
    )
      return "Enlaza la autovía mediante rampas o cruza a otro nivel.";
    if (
      highways.some(
        (a) =>
          a.lanes !== 2 ||
          a.rule ||
          a.approach > 0 ||
          a.raised ||
          a.school ||
          a.cross ||
          !a.median ||
          a.ring ||
          a.access ||
          a.sidewalk ||
          a.bump ||
          a.parking ||
          a.rev,
      )
    )
      return "Autovía · 2+2 con mediana y sin cruces a nivel.";
    if (
      es.some(
        (a) =>
          a.type === 15 &&
          (a.rule === 3 || a.approach === 3 || a.cross || a.raised || a.school),
      )
    )
      return "Las rampas no admiten pasos de peatones ni semáforos.";
    if (es.some((a) => a.ring && a.rule === 3))
      return "No se admiten semáforos dentro de una rotonda.";
    if (
      es.some(
        (a) =>
          a.climb &&
          (a.lanes !== 2 ||
            ![3, 5, 17, 19, 22].includes(a.type) ||
            a.rev ||
            a.exclusive >= 0 ||
            a.turn),
      )
    )
      return "El carril de lentos requiere dos carriles compatibles en el mismo sentido.";
    if (es.some(a=>a.type===25 && (a.lanes>1 || a.lanes<0 || a.speed>30 || (a.mask&~51)!==0 || a.limits.some(v=>v>30) || a.passing || a.climb || a.median || a.rev || a.aux)))
      return "Peatonal · máximo 30 km/h, un carril por sentido y prioridad peatonal, sin camiones ni autobuses.";
    if (es.some((a) => a.type === 20 && (a.lanes > 1 || a.lanes < 0)))
      return "Los caminos de tierra admiten un único carril por sentido.";
    if (es.some((a) => a.turbo && a.ring !== 2))
      return "Una glorieta turbo requiere dos carriles.";
    if (
      es.some(
        (a) =>
          [5, 17, 18, 19, 21, 22, 23].includes(a.type) &&
          (a.lanes < 0 || a.lanes > 2),
      )
    )
      return "La convencional admite uno o dos carriles por sentido.";
  }
  return "";
}
export const key = (i: number, j: number) => i + "-" + j;
export const pair = (i: number, j: number) =>
  key(Math.min(i, j), Math.max(i, j));
export function slowLaneVehicle(v: number) {
  return v >= 2 && v <= 4;
}
export function laneOK(e: Edge, m: number, v: number, exit = -1) {
  if (v >= 6) return !!(e.mask & 15);
  if (v === 5) return !!(e.mask & e.zone & 32);
  return (
    (!e.climb || (m === 1) === slowLaneVehicle(v)) &&
    !!(e.mask & (1 << v)) &&
    (!!(e.zone & (1 << v)) || (e.delivery && v === 1)) &&
    !!((e.allowed[m] ?? 63) & (1 << v)) &&
    (exit < 0 || !!((e.exits[m] ?? 63) & (1 << exit))) &&
    (e.exclusive < 0 || (m === 0) === (e.exclusive === v))
  );
}
export function canPass(
  e: Edge,
  angle: number,
  arms: number,
  oncoming: boolean,
  occupied: boolean,
) {
  return (
    e.passing &&
    !e.climb &&
    !e.rule &&
    !e.cross &&
    !e.ring &&
    !e.bump &&
    !e.raised &&
    !e.school &&
    !e.turn &&
    e.exclusive < 0 &&
    angle < 2 &&
    arms <= 2 &&
    !occupied &&
    (e.lanes > 1 ||
      (!oncoming &&
        !e.median &&
        !e.barrier &&
        [5, 17, 19, 22].includes(e.type)))
  );
}
export function segment(net: Net, i: number, j: number) {
  const result = [[i, j]],
    seen = new Set([i, j]);
  function extend(a: number, b: number, back: boolean) {
    while (net[b]?.length === 2) {
      const n = net[b].find((e) => e.to !== a)!;
      if (!n) break;
      if (
        seen.has(n.to) ||
        n.ring ||
        n.type !== net[i].find((e) => e.to === j)!.type
      )
        break;
      seen.add(n.to);
      if (back) result.unshift([n.to, b]);
      else result.push([b, n.to]);
      a = b;
      b = n.to;
    }
  }
  extend(i, j, false);
  extend(j, i, true);
  return result;
}
export function updatePair(
  net: Net,
  links: number[][],
  patch: Partial<Edge>,
  reverse?: Partial<Edge>,
) {
  const next = { ...net };
  let total = 0;
  for (const [i, j] of links)
    for (const dir of [0, 1]) {
      const p = dir ? reverse : patch;
      if (!p) continue;
      const a = dir ? j : i,
        b = dir ? i : j;
      next[a] = next[a].map((e) => {
        if (e.to !== b) return e;
        const n = { ...e, ...p };
        const cost =
          Math.max(0, n.lanes - e.lanes) * c.extra +
          (!e.climb && n.climb ? c.mark * 3 : 0) +
          (!e.aux && n.aux ? c.extra : 0) +
          (!e.panel && n.panel ? c.sign : 0) +
          (n.rev && !e.rev && !dir ? c.reverse : 0) +
          (e.passing !== n.passing ? c.mark : 0) +
          (e.zone !== n.zone ? c.zone : 0);
        total += cost;
        n.paid += cost;
        return n;
      });
    }
  return { next, total };
}
export function ring(
  net: Net,
  i: number,
  count: number,
  diameter: number,
  turbo = false,
  world?: World,
) {
  if (turbo) count = 2;
  const edges = net[i] ?? [],
    old = edges[0];
  if (
    !old ||
    edges.length < 2 ||
    edges.some((e) => [6, 8, 9, 24].includes(e.type)) ||
    (count > 0 && (i < 0 || i >= layer ||
      edges.some(e => e.to >= layer || !near(i).includes(e.to) || [4,5,7].includes(e.ground)) ||
      (world && (X(i) >= world.n || Y(i) >= world.n || [4,5,7].includes(world.t[i]) ||
        edges.some(e => X(e.to) >= world.n || Y(e.to) >= world.n || [4,5,7].includes(world.t[e.to]))))))
  )
    return {
      next: net,
      total: 0,
      error: "Selecciona un cruce compatible con al menos dos accesos.",
    };
  const total = count
    ? (!old.ring ? c.price[14] : 0) +
      Math.max(0, count - (old.ring || 1)) * c.ringLane +
      Math.max(0, diameter - old.diameter) * c.ringSize +
      (turbo && !old.turbo ? c.ringLane : 0)
    : 0;
  const next = {
    ...net,
    [i]: edges.map((a, k) => ({
      ...a,
      ring: count,
      turbo: !!count && turbo,
      diameter,
      rule: 0,
      paid: a.paid + (k ? 0 : total),
    })),
  };
  // Joining a roundabout yields to circulating traffic, even when replacing
  // a previously signalized or STOP-controlled junction.
  for (const a of edges) {
    if (!net[a.to]) continue;
    next[a.to] = net[a.to].map((e) =>
      e.to === i && (count || (old.ring && e.approach === 2))
        ? { ...e, approach: count ? 2 : -1 }
        : e,
    );
  }
  return { next, total, error: "" };
}
export function accessibility(net: Net, towns: number[], v: number) {
  const result = new Set<string>();
  for (const start of towns) {
    if (!net[start]) continue;
    const seen = new Set([start]),
      queue = [start];
    for (const i of queue)
      for (const e of net[i] ?? []) {
        if (seen.has(e.to) || !e.lanes || (!e.access && i === start)) continue;
        let ok = false;
        for (let k = 0; k < e.lanes; k++)
          if (laneOK(e, k, v)) {
            ok = true;
            break;
          }
        if (!ok) continue;
        seen.add(e.to);
        queue.push(e.to);
        if (towns.includes(e.to) && net[e.to]?.find((a) => a.to === i)?.access)
          result.add(key(start, e.to));
      }
  }
  return result;
}
// Occupy only the angular sectors used by the chosen exit, including both merges.
export function arcMask(entry: number, exit: number) {
  let mask = 1 << entry;
  for (let k = 1; k <= ((entry - exit + 6) % 6 || 6); k++)
    mask |= 1 << ((entry - k + 6) % 6);
  return mask;
}

// Turbo lanes are fixed at entry: early exits use outside, long arcs inside.
// Reserve the chosen ring lane, and a shared merge bit for the physical exit.
export function ringLane(entry: number, exit: number, count: number) {
  return count === 2 && ((entry - exit + 6) % 6 || 6) > 2 ? 1 : 0;
}
export function ringReservation(e: Edge, entry: number, exit: number) {
  const sectors = arcMask(entry, exit);
  if (!e.turbo) return sectors | (sectors << 6) | (1 << (12 + exit));
  const inner = ringLane(entry, exit, e.ring);
  const merges = (1 << entry) | (1 << exit);
  return (sectors << (inner * 6)) | (inner ? merges : 0) | (merges << 12);
}
