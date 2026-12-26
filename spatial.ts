import { X, Y, xy } from "./world.ts";

// 16×16 chunks align with the existing sector rasterizer and packed stride.
const cell = 16,
  columns = 32,
  h = Math.sqrt(0.75);
export class SpatialIndex<T> {
  buckets = new Map<number, T[]>();
  rebuild(values: Iterable<T>, position: (v: T) => number) {
    this.buckets.clear();
    for (const value of values) {
      const i = position(value);
      if (!Number.isFinite(i) || i < 0) continue;
      const k = Math.floor(X(i) / cell) + Math.floor(Y(i) / cell) * columns;
      const bucket = this.buckets.get(k);
      if (bucket) bucket.push(value);
      else this.buckets.set(k, [value]);
    }
  }
  // Coordinates use the same staggered hex projection as xy(). Include the
  // half-cell horizontal offset and a configurable border for curves/sprites.
  query(left: number, top: number, right: number, bottom: number, margin = 0) {
    const result: T[] = [];
    const x0 = Math.max(0, Math.floor((left - margin - 0.5) / cell));
    const x1 = Math.min(columns - 1, Math.floor((right + margin) / cell));
    const y0 = Math.max(0, Math.floor((top - margin) / h / cell));
    const y1 = Math.min(columns - 1, Math.floor((bottom + margin) / h / cell));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const bucket = this.buckets.get(y * columns + x);
        if (bucket) for (const v of bucket) result.push(v);
      }
    return result;
  }
}
export function roadWindow(
  index: SpatialIndex<number>,
  x: number,
  y: number,
  r: number,
  b: number,
  margin = 0,
) {
  return index
    .query(x, y, r, b, margin)
    .filter((i) => {
      const [u, v] = xy(i);
      return (
        u >= x - margin && u < r + margin && v >= y - margin && v < b + margin
      );
    })
    .sort((a, b) => a - b);
}

// Physical components are a conservative connectivity precheck: direction,
// lanes, closures and access rules are still evaluated by the exact router.
export function roadComponents(net: import("./roads.ts").Net) {
  const parent = new Map<number, number>();
  function root(i: number) {
    if (!parent.has(i)) parent.set(i, i);
    let r = i;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (parent.get(i) !== i) {
      const next = parent.get(i)!;
      parent.set(i, r);
      i = next;
    }
    return r;
  }
  for (const key in net) {
    const i = +key;
    root(i);
    for (const e of net[i]) {
      const a = root(i),
        b = root(e.to);
      if (a !== b) parent.set(b, a);
    }
  }
  for (const i of parent.keys()) parent.set(i, root(i));
  return parent;
}
