import { turnAngle } from "./geometry.ts";
import { cfg as c } from "./config.ts";
import { type Net, type Edge, side } from "./roads.ts";
import { canPass, laneOK, key, pair } from "./mobility.ts";
import { targetSpeed } from "./safety.ts";
import type { Car } from "./sim.ts";
export type Pass = {
  leader: number;
  until: number;
  links: string[];
  lane: number;
};
export const spacing = (a: Car, b: Car, weather: number) =>
  (c.lengths[a.v] + c.lengths[b.v]) / 2 +
  c.clearanceGap * c.weatherGap[weather];
export const preferred = (a: Car, e: Edge, weather = 0, load = 0) =>
  targetSpeed(a, e, weather, load);
export function consider(
  a: Car,
  b: Car,
  net: Net,
  load: Record<string, number>,
  reserved: Set<string>,
  blocked: Record<string, number>,
  stops: Map<string, number>,
  weather: number,
  lane: (i: number, j: number, l: number) => Car[],
): Pass | undefined {
  const { p, k } = a,
    i = p[k],
    j = p[k + 1],
    e = net[i].find((f) => f.to === j)!;
  const target = e.lanes > 1 ? 1 : -2,
    fast = Math.min(
      preferred(a, e, weather, load[key(i, j)] || 0),
      e.limits[target] || Infinity,
    ),
    slow = preferred(b, e, weather, load[key(i, j)] || 0);
  if (
    fast - slow < c.passDelta ||
    a.v >= 4 ||
    b.rescue ||
    a.s + 5 < b.s ||
    a.x >= b.x
  )
    return;
  const gap = spacing(a, b, weather);
  const length = ((b.x - a.x + gap) * fast) / (fast - slow) + 0.14;
  if (length > c.sight || length > p.length - 1 - k - a.x) return;
  const links: string[] = [];
  const end = k + Math.ceil(a.x + length);
  for (let n = k; n < end; n++) {
    const u = p[n],
      v = p[n + 1],
      w = p[n + 2],
      f = net[u].find((s) => s.to === v)!,
      token = pair(u, v);
    const angle =
      w === undefined ? 0 : turnAngle(net,u,v,w);
    if (
      f.rev ||
      f.type !== e.type ||
      f.lanes !== e.lanes ||
      blocked[token] ||
      reserved.has(token) ||
      stops.has(key(u, v)) ||
      stops.has(key(v, u)) ||
      net[u].some(
        (r) =>
          r.rule || r.approach > 0 || r.cross || r.raised || r.school || r.ring,
      ) ||
      net[v].some(
        (r) =>
          r.rule || r.approach > 0 || r.cross || r.raised || r.school || r.ring,
      ) ||
      !laneOK(f, Math.max(target, 0), a.v, w === undefined ? -1 : side(v, w)) ||
      !canPass(
        f,
        angle,
        Math.max(net[u].length, net[v].length),
        !!load[key(v, u)],
        !!lane(u, v, target).length,
      )
    )
      return;
    if (
      lane(u, v, 0).some((car) => car !== a && car !== b && n - k + car.x > a.x)
    )
      return;
    if (target === -2 && w !== undefined && load[key(w, v)]) return;
    links.push(token);
  }
  return { leader: b.id, until: end, links, lane: target };
}
