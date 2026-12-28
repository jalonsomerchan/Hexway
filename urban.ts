import { defaults, type Net } from "./roads.ts";
import {
  cityRadius,
  dist,
  layer,
  near,
  X,
  Y,
  type World,
} from "./world.ts";
import {
  FOOTPATH,
  PEDESTRIAN_STREET,
  URBAN_ROAD,
  urbanTiles,
} from "./urban-zones.ts";

// A small pair of streets, rather than a pre-built grid. The player expands
// each neighbourhood. A capital starts with longer avenues, not a ring road.
export function initialUrbanNetwork(w: World): Net {
  const net: Net = {},
    cells = urbanTiles(w);
  const link = (a: number, b: number, type: number) => {
    if (net[a]?.some((e) => e.to === b)) return;
    // Municipal infrastructure: no initial player cost, refund or upkeep.
    for (const [i, j] of [[a, b], [b, a]])
      (net[i] ??= []).push({
        ...defaults(type),
        to: j,
        paid: 0,
        ground: w.t[i],
      });
  };
  for (const c of w.cities) {
    const center = c.i;
    const radius = Math.min(c.capital ? 8 : c.pop >= 1900 ? 3 : 2, cityRadius(c));
    const local = (i: number, margin = radius) =>
      i >= 0 &&
      i < layer &&
      X(i) < w.n &&
      Y(i) < w.n &&
      dist(center, i) <= margin &&
      cells.has(i) &&
      w.t[i] <= 2;
    const neighbor = w.cities
      .filter((a) => a.i !== center)
      .sort((a, b) => dist(center, a.i) - dist(center, b.i) || a.i - b.i)[0];
    const axis = near(center)
      .map((i, k) => ({ k, d: neighbor ? dist(i, neighbor.i) : k }))
      .sort((a, b) => a.d - b.d || a.k - b.k)[0].k;
    // Select the viable pair of crossing axes; on a capital with a barrier,
    // prefer a longer uninterrupted second avenue over an isolated fragment.
    const path = (d: number) => {
      const result = [center];
      let i = center;
      for (let l = 0; l < radius; l++) {
        const j = near(i)[d];
        if (!local(j)) break;
        result.push(j);
        i = j;
      }
      return result;
    };
    const axes = [0, 1, 2].map((offset) => {
      const k = (axis + offset) % 6;
      return { k, paths: [path(k), path((k + 3) % 6)] };
    });
    const length = (entry: typeof axes[number]) =>
      entry.paths.reduce((sum, p) => sum + p.length - 1, 0);
    const primary = c.capital
      ? [...axes].sort((a,b) => length(b) - length(a))[0]
      : axes[0];
    const secondary = axes.filter((entry) => entry !== primary)
      .sort((a,b) => length(b) - length(a))[0];
    const reachable = new Set([center]);
    for (const p of [...primary.paths, ...secondary.paths])
      for (let i = 1; i < p.length; i++) {
        link(p[i-1], p[i], URBAN_ROAD);
        reachable.add(p[i]);
      }

    // One short neighbourhood pedestrian connection in a town and two
    // in the capital. It connects existing streets where possible.
    let count = 0;
    const alleyLimit = c.capital ? 2 : 1;
    const candidates = [...reachable].filter(i => i !== center)
      .sort((a, b) => dist(center,a) - dist(center,b) || a - b);
    for (const i of candidates) {
      if (count >= alleyLimit) break;
      for (const j of near(i)) {
        if (!local(j, Math.min(radius + 1, cityRadius(c))) || net[j]) continue;
        const k = near(j).find((v) => v !== i && reachable.has(v) &&
          !(net[i]?.some(e => e.to === v && e.type === PEDESTRIAN_STREET)));
        if (k === undefined) continue;
        link(i, j, PEDESTRIAN_STREET);
        link(j, k, PEDESTRIAN_STREET);
        count++;
        break;
      }
    }
    // A clipped city may have no shortcut. A single connected access is
    // preferable to adding more collector streets merely to draw a crossing.
    if (!count)
      outer: for (const i of [center, ...candidates])
        for (const j of near(i))
          if (local(j, Math.min(radius + 1, cityRadius(c))) && !net[j]) {
            link(i, j, PEDESTRIAN_STREET);
            break outer;
          }

    for (const i of reachable) {
      const arms = net[i] ?? [];
      if (arms.length < 3) continue;
      const urban = arms.filter((e) => e.type === URBAN_ROAD);
      if (urban.length < 2) continue;
      for (const e of urban) e.cross = true;
    }
  }
  return net;
}
export { FOOTPATH };
