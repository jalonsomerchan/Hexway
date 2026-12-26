import { cfg as c } from "./config.ts";
import type { Edge, Net } from "./roads.ts";
export const advanced = () => ({
  aux: 0,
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
  if (e.type === 6)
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
      rev: false,
      mask: e.mask & 15,
    });
  if (e.type === 5) e.lanes = Math.max(1, Math.min(2, e.lanes));
  if (e.type === 15) e.mask &= 15;
  return e;
}
export function problem(net: Net) {
  for (let es of Object.values(net)) {
    const highways = es.filter((a) => a.type === 6);
    if (
      highways.length &&
      (highways.length > 2 || es.some((a) => ![6, 15].includes(a.type)))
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
    if (es.some((a) => a.type === 5 && (a.lanes < 0 || a.lanes > 2)))
      return "La convencional admite uno o dos carriles por sentido.";
  }
  return "";
}
export const key = (i: number, j: number) => i + "-" + j;
export const pair = (i: number, j: number) =>
  key(Math.min(i, j), Math.max(i, j));
export function laneOK(e: Edge, m: number, v: number, exit = -1) {
  if (v >= 6) return !!(e.mask & 15);
  if (v === 5) return !!(e.mask & e.zone & 32);
  return (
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
    (e.lanes > 1 || (!oncoming && !e.median && !e.barrier && e.type === 5))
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
export function ring(net: Net, i: number, count: number, diameter: number) {
  const edges = net[i] ?? [],
    old = edges[0];
  if (!old || edges.length < 2 || edges.some((e) => [6, 8, 9].includes(e.type)))
    return {
      next: net,
      total: 0,
      error: "Selecciona un cruce compatible con al menos dos accesos.",
    };
  const total = count
    ? (!old.ring ? c.price[14] : 0) +
      Math.max(0, count - (old.ring || 1)) * c.ringLane +
      Math.max(0, diameter - old.diameter) * c.ringSize
    : 0;
  return {
    next: {
      ...net,
      [i]: edges.map((a, k) => ({
        ...a,
        ring: count,
        diameter,
        rule: 0,
        paid: a.paid + (k ? 0 : total),
      })),
    },
    total,
    error: "",
  };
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
