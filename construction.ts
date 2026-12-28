import { pair } from "./mobility.ts";
import type { Edge, Net } from "./roads.ts";
import type { Event } from "./operations.ts";
import { route } from "./roads.ts";

// Construction is a capital expenditure, separate from paid conservation.
// Time is measured in simulation seconds; a pause never advances a project.
const structure = (e?: Edge) =>
  e &&
  [
    e.type,
    e.lanes,
    e.ring,
    e.diameter,
    e.aux,
    e.climb,
    e.turbo,
    e.guardrail,
    e.overpass,
    e.median,
    e.sidewalk,
  ].join(":");
export type ConstructionLink = {
  i: number;
  j: number;
  closed: number;
  weight: number;
};
export type ConstructionPlan = {
  links: ConstructionLink[];
  affected: Set<string>;
  instant: Set<string>;
  duration: number;
  closed: number;
  partial: number;
};
// Calibrated simulated seconds: fixed preparation + scale with route length.
export const constructionRate: Record<number, number> = {
  20: 0,
  21: 0.45,
  25: 0.6,
  2: 0.75,
  19: 1.15,
  22: 1.8,
  23: 2.7,
  6: 4,
  24: 5.5,
  11: 4.5,
  12: 6,
  13: 4.5,
  14: 2.4,
  15: 2.5,
};
export function weight(e: Edge) {
  const base = constructionRate[e.type] ?? 1;
  if (base === 0 && !e.ring && !e.overpass) return 0;
  const terrain =
    e.ground === 3 ? 1.45 : [2, 4, 5, 6].includes(e.ground) ? 1.2 : 1;
  return (
    Math.max(base, e.ring ? 2.4 : 0, e.overpass ? 4.5 : 0) *
    terrain *
    (1 + Math.max(0, e.lanes - 1) * 0.2)
  );
}
export function constructionDuration(weights: number[]) {
  if (!weights.length) return 0;
  const max = weights.reduce((n, w) => Math.max(n, w), 0);
  return Math.min(
    300,
    Math.ceil(
      3 * max +
        4 * Math.sqrt(weights.reduce((a, b) => a + b, 0)) * Math.sqrt(max),
    ),
  );
}
export function constructionPlan(
  before: Net,
  after: Net,
  changed?: number[],
): ConstructionPlan {
  const pairs = new Map<string, [number, number]>();
  for (const i of changed ??
    Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))
      .map(Number)
      .filter((i) => before[i] !== after[i])) {
    for (const e of [...(before[i] ?? []), ...(after[i] ?? [])]) {
      const a = Math.min(i, e.to),
        b = Math.max(i, e.to);
      pairs.set(pair(a, b), [a, b]);
    }
  }
  const affected = new Set<string>(),
    instant = new Set<string>(),
    links: ConstructionLink[] = [];
  for (const [k, [i, j]] of pairs) {
    const old = [
      before[i]?.find((e) => e.to === j),
      before[j]?.find((e) => e.to === i),
    ];
    const next = [
      after[i]?.find((e) => e.to === j),
      after[j]?.find((e) => e.to === i),
    ];
    if (old.every((e, n) => structure(e) === structure(next[n]))) continue;
    affected.add(k);
    // Demolition and an operational one-way closure are immediate, not construction.
    if (
      !next.some(Boolean) ||
      !next.some(
        (e, n) =>
          e &&
          (!old[n] ||
            (structure(e) !== structure(old[n]) &&
              (e.lanes > 0 || old[n]?.type !== e.type))),
      )
    )
      continue;
    const live = next.flatMap((e, n) => (e?.lanes ? [{ e, old: old[n] }] : []));
    const partial =
      live.length > 0 && live.every(({ e, old }) => old?.lanes && e.lanes >= 2);
    const work = Math.max(...next.filter((e): e is Edge => !!e).map(weight));
    if (!work) {
      instant.add(k);
      continue;
    }
    links.push({
      i,
      j,
      closed: partial ? 1 : 99,
      weight: work,
    });
  }
  return {
    links,
    affected,
    instant,
    duration: constructionDuration(links.map((l) => l.weight)),
    closed: links.filter((l) => l.closed === 99).length,
    partial: links.filter((l) => l.closed !== 99).length,
  };
}
export function constructionEvents(
  plan: ConstructionPlan,
  time: number,
  lastId: number,
): Event[] {
  return plan.links.map((l, n) => ({
    i: l.i,
    j: l.j,
    kind: 2,
    start: time,
    end: time + plan.duration,
    closed: l.closed,
    arrived: [],
    id: lastId + n + 1,
    project: lastId + 1,
    started: true,
  }));
}
export function activeClosures(events: Event[], time: number, net?: Net, manual: Record<string, boolean> = {}) {
  const closed: Record<string, number> = {};
  for (const e of events) {
    if (
      e.start > time ||
      time >= e.end ||
      (net && !net[e.i]?.some((a) => a.to === e.j))
    )
      continue;
    const k = pair(e.i, e.j);
    closed[k] = Math.max(closed[k] ?? 0, e.closed);
  }
  for (const [k, enabled] of Object.entries(manual)) {
    if (!enabled) continue;
    const [i,j] = k.split("-").map(Number);
    if (!net || net[i]?.some(e => e.to === j) || net[j]?.some(e => e.to === i)) closed[k] = 99;
  }
  return closed;
}
// Show one notice per capital works project, rather than one per hexagon.
export function workNotices(events: Event[]) {
  const groups = new Map<
    number,
    { event: Event; links: number; full: number }
  >();
  for (const event of events) {
    const k = event.project ?? event.id;
    const group = groups.get(k) ?? { event, links: 0, full: 0 };
    group.links++;
    group.full += Number(event.closed === 99);
    groups.set(k, group);
  }
  return [...groups.values()];
}
export function workDetour(
  net: Net,
  events: Event[],
  time: number,
  i: number,
  j: number,
) {
  // An explicit bypass check: avoid this work even when a lane remains open.
  const blocked = activeClosures(events, time, net);
  blocked[pair(i, j)] = 99;
  return route(net, i, j, 0, {}, -1, blocked);
}
