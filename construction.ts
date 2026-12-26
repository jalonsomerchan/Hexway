import { pair } from "./mobility.ts";
import type { Edge, Net } from "./roads.ts";
import type { Event } from "./operations.ts";
import { route } from "./roads.ts";

// Construction is a capital expenditure, separate from paid conservation.
// Time is measured in simulation seconds; a pause never advances a project.
export const constructionConfig = {
  minimum: 10,
  maximum: 100,
  base: 6,
  sqrtFactor: 4,
  infrastructureFactor: 2,
} as const;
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
  duration: number;
  closed: number;
  partial: number;
};
function weight(e: Edge) {
  return Math.max(
    1,
    e.type === 12
      ? 5
      : [11, 13].includes(e.type)
        ? 4
        : e.type === 6 || e.ring
          ? 3
          : 1,
    e.lanes,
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
    links.push({
      i,
      j,
      closed: partial ? 1 : 99,
      weight: Math.max(...next.filter((e): e is Edge => !!e).map(weight)),
    });
  }
  const total = links.reduce((n, l) => n + l.weight, 0);
  return {
    links,
    affected,
    duration: links.length
      ? Math.min(
          constructionConfig.maximum,
          Math.max(
            constructionConfig.minimum,
            Math.ceil(
              constructionConfig.base +
                constructionConfig.sqrtFactor * Math.sqrt(total) +
                constructionConfig.infrastructureFactor *
                  Math.max(...links.map((l) => l.weight)),
            ),
          ),
        )
      : 0,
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
export function activeClosures(events: Event[], time: number, net?: Net) {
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
