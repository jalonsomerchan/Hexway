import { xy, near, layer } from "./world.ts";
import type { Net } from "./roads.ts";

export type Pose = { x: number; y: number; angle: number };
export const laneWidth = 0.112;
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const mix = (a: number, b: number, t: number) => a + (b - a) * smooth(t);
export function shift(p: Pose, d: number): Pose {
  return {
    x: p.x - Math.sin(p.angle) * d,
    y: p.y + Math.cos(p.angle) * d,
    angle: p.angle,
  };
}
export function section(net: Net, i: number, j: number) {
  const e = net[i]?.find((e) => e.to === j),
    r = net[j]?.find((e) => e.to === i);
  const right = (e?.lanes ?? 1) + Number(!!e?.aux),
    left = (r?.lanes ?? 1) + Number(!!r?.aux);
  const median = e?.median || r?.median ? 0.042 : 0;
  const rev = e?.rev || r?.rev;
  const w = Math.min(
    laneWidth,
    (0.462 - median) / Math.max(1, right + left + Number(!!rev)),
  );
  const divider = ((left - right) * w) / 2;
  const core = rev ? w : median;
  return {
    right,
    left,
    w,
    divider,
    core,
    half: ((left + right) * w + core) / 2 + 0.036,
    offset: (l: number) =>
      rev
        ? (1 - l) * w
        : divider + (l < 0 ? ((l + 1) * w) / 2 : (l + 0.5) * w) + core / 2,
  };
}
// Only explicitly built vertical corridors are projected. Legacy roads retain
// their previous shape. Junctions share the same position in both directions.
export function straightPosition(net: Net, i: number): number[] | undefined {
  const row = net[i];
  const x = row?.find(e => e.straightX !== undefined)?.straightX;
  if (x === undefined || !Number.isFinite(x) || row.some(e => e.ring || (e.straightX !== undefined && e.straightX !== x))) return;
  const [u,v] = xy(i);
  if (Math.abs(x-u)>0.50001) return;
  // Roundabout entries use their original radial hex directions.
  if (row.some(e => net[e.to]?.[0]?.ring)) return;
  return [x,v];
}
export function turnAngle(net: Net, prev: number, i: number, next: number) {
  const a = near(i % layer), old = Math.abs(3-Math.abs(a.indexOf(prev % layer)-a.indexOf(next % layer)));
  const p = straightPosition(net,prev), q = straightPosition(net,i), r = straightPosition(net,next);
  if (!p && !q && !r) return old;
  const [u,v] = p ?? xy(prev), [x,y] = q ?? xy(i), [m,n] = r ?? xy(next);
  const delta = Math.atan2(n-y,m-x)-Math.atan2(y-v,x-u);
  return Math.min(3,Math.round(Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))*3/Math.PI));
}
// Reduce alternating hex steps while keeping junctions and end anchors fixed.
export function pivot(net: Net, i: number) {
  const straight = straightPosition(net,i);
  if (straight) return straight;
  const edges = net[i],
    [x, y] = xy(i);
  if (!edges || edges.length !== 2 || edges[0].ring || edges.some(e=>e.straightX !== undefined)) return [x, y];
  const a = edges[0].to,
    b = edges[1].to,
    [u, v] = xy(a),
    [m, n] = xy(b);
  const dx = u + m - 2 * x,
    dy = v + n - 2 * y;
  if (Math.abs(Math.hypot(dx, dy) - 1) > 0.001) return [x, y];
  for (const j of [a, b]) {
    const row = net[j];
    if (row?.length !== 2 || row[0].ring) continue;
    const [px, py] = xy(j),
      [qx, qy] = xy(row.find((e) => e.to !== i)!.to);
    if (Math.hypot(qx + x - 2 * px + dx, qy + y - 2 * py + dy) < 0.01)
      return [x + dx * 0.25, y + dy * 0.25];
  }
  return [x, y];
}
// Each arc is tangent at the two shared edge midpoints. Signed radius
// keeps the normal and lane order continuous through right and left bends.
export function bend(prev: number, i: number, next: number, net?: Net) {
  const pos = (n: number) => (net ? pivot(net, n) : xy(n));
  const [x, y] = pos(i),
    [u, v] = pos(prev),
    [a, b] = pos(next);
  const start = Math.atan2(y - v, x - u),
    end = Math.atan2(b - y, a - x);
  const delta = Math.atan2(Math.sin(end - start), Math.cos(end - start));
  const angle = Math.round((Math.abs(delta) * 3) / Math.PI);
  const curved =
    Math.abs(Math.hypot(x - u, y - v) - 1) > 0.001 ||
    Math.abs(Math.hypot(a - x, b - y) - 1) > 0.001;
  const radius = angle === 0 ? Infinity : 0.5 / Math.tan(delta / 2);
  function at(t: number): Pose {
    if (curved) {
      const w = 1 - t;
      return {
        x: x + 0.5 * ((u - x) * w * w + (a - x) * t * t),
        y: y + 0.5 * ((v - y) * w * w + (b - y) * t * t),
        angle: Math.atan2((y - v) * w + (b - y) * t, (x - u) * w + (a - x) * t),
      };
    }
    const dir = start + delta * t;
    if (!angle)
      return {
        x: x + (a - x) * (t - 0.5),
        y: y + (b - y) * (t - 0.5),
        angle: start,
      };
    if (angle === 3)
      return {
        x: (x + u) / 2 + (x - u) * t * (1 - t),
        y: (y + v) / 2 + (y - v) * t * (1 - t),
        angle: dir,
      };
    return {
      x: (x + u) / 2 + radius * (Math.sin(dir) - Math.sin(start)),
      y: (y + v) / 2 + radius * (Math.cos(start) - Math.cos(dir)),
      angle: dir,
    };
  }
  return {
    angle,
    radius,
    at,
    length: (offset = 0) => {
      if (!curved)
        return !angle ? 1 : Math.max(0.32, Math.abs((radius - offset) * delta));
      let last = shift(at(0), offset),
        distance = 0;
      for (let k = 1; k <= 8; k++) {
        const current = shift(at(k / 8), offset);
        distance += Math.hypot(current.x - last.x, current.y - last.y);
        last = current;
      }
      return Math.max(0.32, distance);
    },
  };
}
export function trajectory(
  net: Net,
  prev: number,
  i: number,
  j: number,
  next: number,
  t: number,
  l: number,
  walk = false,
) {
  const first = t < 0.5,
    node = first ? i : j,
    from = first ? prev : i,
    to = first ? j : next;
  const offset = (u: number, v: number) => {
    const s = section(net, u, v);
    return walk ? s.half + 0.022 : s.offset(l);
  };
  if (from < 0 || to < 0 || net[node]?.[0]?.ring) {
    const [x, y] = pivot(net, i),
      [u, v] = pivot(net, j);
    return shift(
      {
        x: x + t * (u - x),
        y: y + t * (v - y),
        angle: Math.atan2(v - y, u - x),
      },
      offset(i, j),
    );
  }
  const h = first ? t + 0.5 : t - 0.5,
    curve = bend(from, node, to, net);
  const d = mix(offset(from, node), offset(node, to), h);
  return shift(curve.at(h), d);
}
export function ringPose(
  i: number,
  entry: number,
  exit: number,
  t: number,
  diameter: number,
  inner: number,
  inOffset: number,
  outOffset: number,
) {
  const [x, y] = xy(i),
    sweep = (entry - exit + 6) % 6 || 6,
    r = (diameter === 2 ? 13 : 10) / 32 - 0.065 - inner * 0.1;
  const radial = (side: number, d: number, lat: number) =>
    shift(
      {
        x: x + d * Math.cos((side * Math.PI) / 3),
        y: y + d * Math.sin((side * Math.PI) / 3),
        angle: (side * Math.PI) / 3,
      },
      lat,
    );
  const a = radial(entry, 0.5, -inOffset),
    b = radial(exit, 0.5, outOffset);
  const point = (u: number) => {
    const f = Math.max(0, Math.min(1, (u - 0.12) / 0.76)),
      theta = ((entry - sweep * f) * Math.PI) / 3;
    const px = x + r * Math.cos(theta),
      py = y + r * Math.sin(theta);
    if (u >= 0.12 && u <= 0.88) return [px, py];
    const enter = u < 0.12,
      v = enter ? u / 0.12 : (1 - u) / 0.12;
    const p = enter ? a : b,
      h = enter ? 1 : -1;
    const w = 0.08 * h;
    return [
      (1 - v) ** 3 * p.x +
        3 * (1 - v) ** 2 * v * (p.x - 0.085 * Math.cos(p.angle)) +
        3 * (1 - v) * v * v * (px - w * Math.sin(theta)) +
        v ** 3 * px,
      (1 - v) ** 3 * p.y +
        3 * (1 - v) ** 2 * v * (p.y - 0.085 * Math.sin(p.angle)) +
        3 * (1 - v) * v * v * (py + w * Math.cos(theta)) +
        v ** 3 * py,
    ];
  };
  const [px, py] = point(t),
    before = point(Math.max(0, t - 0.001)),
    after = point(Math.min(1, t + 0.001));
  return {
    x: px,
    y: py,
    angle: Math.atan2(after[1] - before[1], after[0] - before[0]),
  };
}
