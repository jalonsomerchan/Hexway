import { X, Y, id, xy, near, layer, type World } from "./world.ts";
import { cityRoadType, urbanTiles } from "./urban-zones.ts";
import type { Net } from "./roads.ts";

// The graph still uses ordinary adjacent hexes. A north/south centerline
// crosses the shared edge of the two staggered tiles in each intermediate row.
// Pick one logical tile, but validate both tiles the pavement actually touches.
export function verticalTrace(w: World, net: Net, start: number, end: number, type: number): number[] {
  if (start === end || start < 0 || end < 0 || start >= layer || end >= layer ||
      X(start) >= w.n || X(end) >= w.n || Y(start) >= w.n || Y(end) >= w.n) return [];
  const x = xy(start)[0], from = Y(start), to = Y(end);
  if (xy(end)[0] !== x || Math.abs(from - to) < 2) return [];
  const urban = urbanTiles(w);
  const step = Math.sign(to - from);
  const path = [start];
  const valid = (i: number) => i >= 0 && X(i) < w.n && Y(i) < w.n &&
    w.t[i] !== 7 && cityRoadType(w, urban, i, i, type) !== null;
  if (!valid(start) || !valid(end)) return [];
  if ([start,end].some(i=>net[i]?.some(e=>e.ring || (e.straightX !== undefined && e.straightX !== x)))) return [];
  for (let y = from + step; y !== to; y += step) {
    const col = x - (y % 2) * 0.5;
    const cols = Number.isInteger(col) ? [col] : [Math.floor(col), Math.ceil(col)];
    if (cols.some(q => q < 0 || q >= w.n)) return [];
    const candidates = cols.map(q => id(q, y));
    if (candidates.some(i => !valid(i))) return [];
    if (candidates.length === 2) {
      // Do not lay a straight road along a protected area, mixed land/water,
      // or a municipal boundary that requires different roadway classes.
      const [a, b] = candidates;
      const water = (n: number) => [4, 5].includes(w.t[n]);
      if (water(a) !== water(b) || cityRoadType(w, urban, a, a, type) !== cityRoadType(w, urban, b, b, type)) return [];
    }
    const offset = (type === 12 ? layer : type === 13 ? 2 * layer : 0);
    const marked = (i: number) => net[i + offset]?.some(e => e.straightX === x);
    const available = candidates.filter(i => {
      const row = net[i + offset];
      // Never relocate an established junction just to straighten a new road.
      return !row?.length || (xy(i)[0] === x && !row.some(e => e.ring || (e.straightX !== undefined && e.straightX !== x))) ||
        (marked(i) && !row.some(e => e.ring || (e.straightX !== undefined && e.straightX !== x)));
    });
    const existing = candidates.filter(marked);
    if (existing.length > 1 || (existing.length === 1 && !available.includes(existing[0]))) return [];
    if (!available.length) return [];
    // Reuse the same logical tile in either direction and when extending.
    // Prefer the harder ground if no road already exists: costs stay conservative.
    const chosen = existing[0] ?? available.sort((a,b) => w.t[b] - w.t[a] || a-b)[0];
    if (!near(path.at(-1)!).includes(chosen)) return [];
    path.push(chosen);
  }
  path.push(end);
  if (!path.slice(1).every((i,k) => near(path[k]).includes(i) &&
    cityRoadType(w,urban,path[k],i,type) !== null)) return [];
  return path;
}

export function verticalAlignment(w: World, net: Net, path: number[], type: number) {
  if (path.length < 3) return undefined;
  const trace = verticalTrace(w, net, path[0], path.at(-1)!, type);
  return trace.length === path.length && trace.every((i,k) => path[k] === i) ? xy(path[0])[0] : undefined;
}

// Dragging passes through staggered rows one at a time. Only reinterpret a
// monotone gesture within one half-cell of its initial axis; intentional curves
// and backtracking keep their existing behaviour.
export function verticalGesture(path: number[], end: number) {
  if (!path.length || xy(path[0])[0] !== xy(end)[0]) return false;
  const axis = xy(end)[0], first = Y(path[0]), last = Y(end), dir = Math.sign(last-first);
  return !!dir && path.every((i,k) => Math.abs(xy(i)[0]-axis) <= 0.5 &&
    dir*(Y(i)-first)>=0 && dir*(last-Y(i))>=0 &&
    (k===0 || dir*(Y(i)-Y(path[k-1]))>=0));
}
