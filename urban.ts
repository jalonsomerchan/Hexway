import { defaults, type Net } from "./roads.ts";
import {
  cityRadius,
  dist,
  id,
  layer,
  near,
  Q,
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

// A hierarchy of collector streets and quiet internal blocks. Coordinates
// are in a rotated axial basis so the layout follows the neighbouring town.
export function initialUrbanNetwork(w: World): Net {
  const net: Net = {},
    cells = urbanTiles(w);
  const link = (a: number, b: number, type: number) => {
    if (net[a]?.some((e) => e.to === b)) return;
    // Municipal infrastructure: no initial player cost, refund or upkeep.
    for (const [i, j] of [
      [a, b],
      [b, a],
    ])
      (net[i] ??= []).push({
        ...defaults(type),
        to: j,
        paid: 0,
        ground: w.t[i],
      });
  };
  for (const c of w.cities) {
    const center = c.i,
      radius = c.capital ? 9 : 4 + (c.pop >= 1900 ? 1 : 0);
    const spacing = 3;
    const local = (i: number) =>
      i >= 0 &&
      i < layer &&
      X(i) < w.n &&
      Y(i) < w.n &&
      dist(center, i) <= Math.min(radius, cityRadius(c)) &&
      cells.has(i) &&
      w.t[i] <= 2;
    const neighbor = w.cities
      .filter((a) => a.i !== center)
      .sort((a, b) => dist(center, a.i) - dist(center, b.i) || a.i - b.i)[0];
    const axis = near(center)
      .map((i, k) => ({ k, d: neighbor ? dist(i, neighbor.i) : k }))
      .sort((a, b) => a.d - b.d || a.k - b.k)[0].k;
    const other = (axis + 1) % 6;
    const a = near(center)[axis],
      b = near(center)[other];
    const aq = Q(a) - Q(center),
      ar = Y(a) - Y(center),
      bq = Q(b) - Q(center),
      br = Y(b) - Y(center);
    const determinant = aq * br - ar * bq;
    const coords = (i: number) => {
      const q = Q(i) - Q(center),
        r = Y(i) - Y(center);
      return [(q * br - r * bq) / determinant, (aq * r - ar * q) / determinant];
    };
    const grid = new Map<number, number[]>();
    const add = (i: number, j: number) => {
      if (!local(i) || !local(j)) return;
      (grid.get(i) ?? (grid.set(i, []), grid.get(i)!)).push(j);
      (grid.get(j) ?? (grid.set(j, []), grid.get(j)!)).push(i);
    };
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        const x = X(center) + dx,
          y = Y(center) + dy;
        if (x < 0 || y < 0 || x >= w.n || y >= w.n) continue;
        const i = id(x, y);
        if (!local(i)) continue;
        const [u, v] = coords(i);
        if (v % spacing === 0) add(i, near(i)[axis]);
        if (u % spacing === 0) add(i, near(i)[other]);
        // A capital has a peripheral collector ring that joins its neighbourhoods,
        // not a disconnected ornament. Obstacles can interrupt the ring.
        if (c.capital && dist(i, center) === 8)
          for (const j of near(i))
            if (j > i && dist(j, center) === 8) add(i, j);
      }
    const seen = new Set([center]),
      queue = [center];
    for (const i of queue)
      for (const j of grid.get(i) ?? []) {
        link(i, j, URBAN_ROAD);
        if (!seen.has(j)) {
          seen.add(j);
          queue.push(j);
        }
      }
    // A compact block's internal pedestrian-priority shortcut connects two
    // existing streets. Keep genuine building space between the roads.
    const alleys: number[][] = [];
    for (const i of queue) {
      const [u, v] = coords(i);
      for (const d of [axis, other]) {
        if ((d === axis ? v : u) % spacing === 0) continue;
        let j = i;
        const path = [i];
        for (let l = 1; l <= spacing; l++) {
          j = near(j)[d];
          if (!local(j)) break;
          path.push(j);
          if (seen.has(j)) {
            if (path.length >= 3) alleys.push(path);
            break;
          }
        }
      }
    }
    let count = 0;
    const alleyLimit = c.capital ? 12 : c.pop >= 1900 ? 3 : 2;
    for (const path of alleys) {
      if (count >= alleyLimit) break;
      if (path.slice(1, -1).some((i) => net[i])) continue;
      // Alternate the alleys, leaving roughly half the blocks untouched.
      if (count > 0 && (Q(path[0]) + Y(path[0]) + w.seed) & 1) continue;
      for (let k = 1; k < path.length; k++)
        link(path[k - 1], path[k], PEDESTRIAN_STREET);
      count++;
    }
    // If geography clips every possible alley, a short side street still
    // gives access to homes without breaking the collector grid.
    if (!count)
      outer: for (const i of queue)
        for (const j of near(i))
          if (local(j) && !net[j]) {
            const k = near(j).find((k) => k !== i && seen.has(k) && local(k));
            if (k !== undefined) {
              link(i, j, PEDESTRIAN_STREET);
              link(j, k, PEDESTRIAN_STREET);
              break outer;
            }
          }
    // Mark pedestrian crossings on incoming arms near actual intersections.
    // Shared pedestrian streets don't need zebra markings themselves.
    for (const i of queue) {
      const arms = net[i] ?? [];
      if (arms.length < 3) continue;
      const urban = arms.filter((e) => e.type === URBAN_ROAD);
      if (urban.length < 2) continue;
      const [u, v] = coords(i);
      if (
        !arms.some((e) => e.type === PEDESTRIAN_STREET) &&
        i !== center &&
        (Math.round(u / spacing) + Math.round(v / spacing)) & 1
      )
        continue;
      for (const e of urban) e.cross = true;
    }
  }
  return net;
}
export { FOOTPATH };
