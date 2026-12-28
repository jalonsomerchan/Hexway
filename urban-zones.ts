import { cityRadius, dist, id, layer, X, Y, type World } from "./world.ts";
import type { Net } from "./roads.ts";

export const PEDESTRIAN_STREET = 25;
export const URBAN_ROAD = 2;
export const FOOTPATH = 8;
export const urbanRestriction =
  "Dentro de la ciudad solo se permiten calles urbanas o peatonales.";
const urbanTypes = new Set([URBAN_ROAD, FOOTPATH, PEDESTRIAN_STREET]);
// Interurban surface connections can transition to urban streets at the town
// boundary; a motorway, bridge, tunnel or ramp must be routed outside instead.
const ordinaryRoads = new Set([
  0, 1, 3, 4, 5, 7, 16, 17, 18, 19, 20, 21, 22, 23,
]);
const cached = new WeakMap<
  World,
  { key: string; cells: ReadonlySet<number>; owners: ReadonlyMap<number,number> }
>();
export function urbanTiles(w: World): ReadonlySet<number> {
  const key = w.cities.map((c) => c.i + ":" + cityRadius(c)).join(",");
  const previous = cached.get(w);
  if (previous?.key === key) return previous.cells;
  const cells = new Set<number>();
  const owners = new Map<number,number>();
  for (const city of w.cities) {
    const radius = cityRadius(city);
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        const x = X(city.i) + dx,
          y = Y(city.i) + dy,
          i = id(x, y);
        if (
          x >= 0 &&
          y >= 0 &&
          x < w.n &&
          y < w.n &&
          dist(i, city.i) <= radius &&
          ![4, 5, 7].includes(w.t[i])
        ) {
          cells.add(i);
          const old=owners.get(i);
          if (old===undefined || dist(i,city.i)<dist(i,old)) owners.set(i,city.i);
        }
      }
  }
  cached.set(w, { key, cells, owners });
  return cells;
}
export function urbanOwners(w:World) { urbanTiles(w); return cached.get(w)!.owners; }
export function urbanSegment(cells: ReadonlySet<number>, i: number, j: number) {
  return cells.has(i % layer) || cells.has(j % layer);
}
export function cityRoadType(
  w: World,
  cells: ReadonlySet<number>,
  i: number,
  j: number,
  type: number,
): number | null {
  if (!urbanSegment(cells, i, j)) return type;
  if (
    i >= layer ||
    j >= layer ||
    [4, 5, 7].includes(w.t[i]) ||
    [4, 5, 7].includes(w.t[j])
  )
    return null;
  if (urbanTypes.has(type)) return type;
  return ordinaryRoads.has(type) ? URBAN_ROAD : null;
}
// Grandfather existing roads from old saves; prevent new ones or changes of
// type from bypassing the rule through batch tools, prefabs or other editors.
export function urbanConstructionProblem(w: World, before: Net, after: Net) {
  const cells = urbanTiles(w);
  for (const k in after) {
    const i = +k;
    if (after[i] === before[i]) continue;
    for (const e of after[i]) {
      const old = before[i]?.find((a) => a.to === e.to);
      if (old?.type === e.type) continue;
      if (
        urbanSegment(cells, i, e.to) &&
        (!urbanTypes.has(e.type) ||
          cityRoadType(w, cells, i, e.to, e.type) === null)
      )
        return urbanRestriction;
    }
  }
  return "";
}
export function intercityCenters(w: World, components: Map<number, number>) {
  const counts = new Map<number, number>();
  for (const c of w.cities) {
    const component = components.get(c.i);
    if (component !== undefined)
      counts.set(component, (counts.get(component) ?? 0) + 1);
  }
  return new Set(
    w.cities
      .filter((c) => (counts.get(components.get(c.i) ?? -1) ?? 0) > 1)
      .map((c) => c.i),
  );
}
