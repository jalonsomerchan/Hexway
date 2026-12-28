/** Screen-space layout for construction confirmation. No DOM/game state required. */
export type Point = readonly [number, number];
export type Segment = readonly [Point, Point];
export type Rect = { x: number; y: number; w: number; h: number };
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
function intersection(a: Rect, b: Rect) {
  return (
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  );
}
/** Liang–Barsky segment clipping, including zero-length segments (single-cell works). */
export function intersectsSegment(r: Rect, [a, b]: Segment) {
  const d = [b[0] - a[0], b[1] - a[1]];
  let lo = 0,
    hi = 1;
  for (let k = 0; k < 2; k++) {
    const min = k ? r.y : r.x,
      max = min + (k ? r.h : r.w);
    if (!d[k]) {
      if (a[k] < min || a[k] > max) return false;
      continue;
    }
    const p = (min - a[k]) / d[k],
      q = (max - a[k]) / d[k];
    lo = Math.max(lo, Math.min(p, q));
    hi = Math.min(hi, Math.max(p, q));
    if (lo > hi) return false;
  }
  return true;
}
export function placeBuildConfirmation({
  screen,
  width,
  height,
  anchor,
  segments,
  protectedPoints,
  clearance,
  obstacles,
}: {
  screen: Rect;
  width: number;
  height: number;
  anchor: Point;
  segments: Segment[];
  protectedPoints: Point[];
  clearance: number;
  obstacles: Rect[];
}) {
  const margin = 10,
    gap = clearance + margin;
  const minX = screen.x + margin,
    minY = screen.y + margin,
    maxX = Math.max(minX, screen.x + screen.w - width - margin),
    maxY = Math.max(minY, screen.y + screen.h - height - margin);
  const x = clamp(anchor[0], minX, maxX + width),
    y = clamp(anchor[1], minY, maxY + height);
  const xs = new Set([
    minX,
    maxX,
    x - width - gap,
    x + gap,
    x - width / 2,
    (minX + maxX) / 2,
  ]);
  const ys = new Set([
    minY,
    maxY,
    y - height - gap,
    y + gap,
    y - height / 2,
    (minY + maxY) / 2,
  ]);
  // Use edges of the actual occupied UI and construction footprint so the card
  // can fit beside a long diagonal or vertical road instead of above its midpoint.
  for (const a of obstacles) {
    xs.add(a.x - width - margin);
    xs.add(a.x + a.w + margin);
    ys.add(a.y - height - margin);
    ys.add(a.y + a.h + margin);
  }
  const visible = segments.filter((s) =>
    intersectsSegment(
      {
        x: screen.x - clearance,
        y: screen.y - clearance,
        w: screen.w + 2 * clearance,
        h: screen.h + 2 * clearance,
      },
      s,
    ),
  );
  if (visible.length) {
    const v = visible.flat();
    xs.add(Math.min(...v.map((p) => p[0])) - width - gap);
    xs.add(Math.max(...v.map((p) => p[0])) + gap);
    ys.add(Math.min(...v.map((p) => p[1])) - height - gap);
    ys.add(Math.max(...v.map((p) => p[1])) + gap);
  }
  let best: Rect = { x: minX, y: minY, w: width, h: height },
    bestScore = Infinity;
  for (const px of new Set(Array.from(xs, (n) => clamp(n, minX, maxX))))
    for (const py of new Set(Array.from(ys, (n) => clamp(n, minY, maxY)))) {
      const r = { x: px, y: py, w: width, h: height };
      const padded = {
        x: px - clearance,
        y: py - clearance,
        w: width + 2 * clearance,
        h: height + 2 * clearance,
      };
      const ui = obstacles.reduce((n, a) => n + intersection(r, a), 0);
      const endpoints = protectedPoints.filter((a) =>
        intersectsSegment(padded, [a, a]),
      ).length;
      const crossing = visible.filter((s) =>
        intersectsSegment(padded, s),
      ).length;
      const distance = Math.hypot(px + width / 2 - x, py + height / 2 - y);
      // Keep controls reachable; never overlap the route if an unobstructed
      // candidate exists, and prefer the outside of the map in constrained views.
      const inset = Math.min(px - minX, maxX - px, py - minY, maxY - py);
      const score =
        (ui > 0 ? 1e12 + ui * 1e7 : 0) +
        endpoints * 1e9 +
        crossing * 1e7 +
        distance +
        (crossing || endpoints ? inset * 8 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = r;
      }
    }
  return best;
}
