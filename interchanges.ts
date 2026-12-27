import { urbanTiles, urbanSegment, urbanRestriction } from "./urban-zones.ts";
import { isMotorway } from "./config.ts";
import { cfg } from "./config.ts";
import { defaults, side, route, cost, type Net } from "./roads.ts";
import { layer, near, X, Y, type World } from "./world.ts";
import { pair, problem } from "./mobility.ts";

export const titles = [
  "Entrada simple",
  "Salida simple",
  "Diamante",
  "Diamante con rotondas",
  "Rotonda central",
  "Trompeta",
  "Trébol completo",
  "Enlace parcial",
  "Diamante con vía rápida 2+2",
  "Diamante con glorietas turbo",
  "Enlace direccional en T",
];
export type Layout = {
  kind: number;
  rotation: number;
  flip: boolean;
  size: number;
};
export const layout: Layout = { kind: 0, rotation: 0, flip: false, size: 0 };
export type Link = [number, number];
export type Preview = {
  links: Link[];
  bad: Link[];
  remove: Link[];
  rounds: number[];
};
export function snap(net: Net, i: number) {
  let candidates = [i, ...near(i), ...near(i).flatMap(near)];
  for (const node of candidates) {
    const e = net[node]?.find((e) => isMotorway(e.type));
    if (e) return { center: node, rotation: side(node, e.to) % 3 };
  }
  return { center: i, rotation: 0 };
}
type Coord = [number, number];
export function design({ kind, size }: Layout) {
  const clover = kind === 6,
    s = (clover ? 6 : 3) + size,
    extent = s + 2;
  const parts: { points: Coord[]; type: number; upper: boolean }[] = [],
    rings: Coord[] = [],
    arms: Coord[][] = [];
  const axis = (low: number, high: number, vertical: boolean) =>
    Array.from({ length: high - low + 1 }, (_, k): Coord =>
      vertical ? [0, k + low] : [k + low, 0],
    );
  parts.push({ points: axis(-extent, extent, false), type: 6, upper: false });
  if (kind >= 2 && kind !== 7)
    parts.push({
      points: axis(kind === 5 || kind === 10 ? -s : -extent, extent, true),
      type: clover ? 6 : kind === 8 ? 23 : 22,
      upper: true,
    });
  const add = (p: Coord[], upper = false) => {
    arms.push(p);
    parts.push({ points: p, type: 15, upper });
  };
  function corner(x: number, y: number, n: number, reverse: boolean) {
    const p: Coord[] = [[x * n, 0]];
    for (let k = 1; k <= n; k++) {
      if (x !== y) p.push([x * (n - k + 1), y * k]);
      p.push([x * (n - k), y * k]);
    }
    if (reverse) p.reverse();
    add(p);
  }
  if (kind < 2 || kind === 7) {
    if (kind !== 1) corner(1, 1, s, true);
    if (kind !== 0) corner(-1, 1, s, false);
    parts.push({ points: axis(s, extent, true), type: 22, upper: false });
  } else if (kind === 4) {
    rings.push([0, 0]);
    for (const sign of [-1, 1]) {
      const out: Coord[] = [[sign * s, 0]],
        back: Coord[] = [[0, 0]];
      for (let k = s - 1; k >= 1; k--) out.push([sign * k, sign]);
      out.push([sign, 0], [0, 0]);
      for (let k = 1; k < s; k++) back.push([sign * k, -sign]);
      back.push([sign * s, -sign], [sign * s, 0]);
      add(out, true);
      add(back, true);
    }
  } else {
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        if (kind === 5 && x === -1 && y === -1) {
          const loop: Coord[] = [
            [0, -s],
            [-1, -s],
            [-2, 1 - s],
          ];
          for (let k = 2 - s; k <= -1; k++) loop.push([-2, k]);
          loop.push([-1, -1], [-1, 0]);
          add(loop);
        } else corner(x, y, s, x === y);
        if (clover) {
          const p: Coord[] = [
            [x, 0],
            [x, y],
            [2 * x, y],
            [2 * x, 2 * y],
            [x, 2 * y],
            [0, x === y ? 2 * y : y],
          ];
          if (x !== y) p.reverse();
          add(p);
        }
      }
    if (kind === 3 || kind === 9) rings.push([0, s], [0, -s]);
  }
  return { parts, arms, rings, extent, s };
}
export function prefab(w: World, net: Net, center: number, params: Layout) {
  const { parts, rings, extent, s } = design(params),
    { rotation: r, flip, kind } = params;
  const coord = ([x, y]: Coord) => {
    let i = center;
    for (let k = 0; k < Math.abs(x); k++)
      i = near(i)[(r + (x < 0 ? 3 : 0)) % 6];
    for (let k = 0; k < Math.abs(y); k++)
      i = near(i)[(r + (flip ? 5 : 1) + (y < 0 ? 3 : 0)) % 6];
    return i;
  };
  const urban = urbanTiles(w);
  const preview: Preview = { links: [], bad: [], remove: [], rounds: [] };
  let total = 0,
    error = "",
    blockedByUrban = false,
    next: Net = { ...net };
  const ramps: number[][] = [],
    paths: number[][] = [],
    occupied = new Set<string>(),
    endpoints = new Set<number>();
  const elevated = (x: number, y: number) =>
    x === 0 && Math.abs(y) < (kind === 6 ? 1 : 2);
  for (const part of parts) {
    const p = part.points.map(
      ([x, y], k) =>
        coord([x, y]) +
        (part.upper &&
        (part.type === 15
          ? (k > 0 && k < part.points.length - 1) || x === 0
          : elevated(x, y))
          ? 2 * layer
          : 0),
    );
    paths.push(p);
    endpoints.add(p[0]);
    endpoints.add(p.at(-1)!);
    if (part.type === 15) ramps.push(p);
  }
  for (const [idx, p] of paths.entries()) {
    const partType = parts[idx].type;
    for (let k = 1; k < p.length; k++) {
      const a = p[k - 1],
        b = p[k],
        tok = pair(a, b),
        link: Link = [a, b];
      if (urbanSegment(urban,a,b)) {
        preview.bad.push(link); blockedByUrban = true; error = urbanRestriction; continue;
      }
      if (
        [a, b].some(
          (i) => i < 0 || X(i) >= w.n || Y(i) >= w.n || w.t[i % layer] === 7,
        ) ||
        side(a, b) < 0 ||
        occupied.has(tok)
      ) {
        preview.bad.push(link);
        error = "Trazado fuera de la región, protegido o incompatible.";
        continue;
      }
      occupied.add(tok);
      const old = net[a]?.find((e) => e.to === b);
      const type =
        isMotorway(partType) && isMotorway(old?.type) ? old!.type : partType;
      const preserve = old?.type === type && (type !== 15 || old.lanes === 1);
      if (old && !preserve) preview.remove.push(link);
      else preview.links.push(link);
      const elevated = a >= layer || b >= layer;
      const price = preserve
        ? 0
        : cost(type, w.t[b % layer]) +
          (elevated ? cfg.price[13] : 0) +
          (!old && k === 1 && !next[a] ? cfg.price[type] : 0);
      total += price;
      for (const [u, v] of [
        [a, b],
        [b, a],
      ]) {
        const row = next[u] ?? [],
          prev = row.find((e) => e.to === v);
        const f =
          preserve && prev
            ? { ...prev }
            : {
                ...defaults(type),
                lanes: type === 15 && u === b ? 0 : cfg.lanes[type],
                to: v,
                ground: w.t[u % layer],
                paid: u === a ? price : 0,
              };
        if (type === 15 && u === a && k === p.length - 1) f.rule = 2;
        next[u] = [...row.filter((e) => e.to !== v), f];
      }
    }
  }
  if (blockedByUrban)
    return { next: net, total: 0, preview, error: urbanRestriction, paths, ramps, movements: [], terminals: [] };
  const setRing = ([x, y]: Coord) => {
    const i = coord([x, y]) + (kind === 4 ? layer * 2 : 0);
    if (!next[i]) return;
    preview.rounds.push(i);
    const ringCost = cfg.price[14] + (kind === 9 ? cfg.ringLane * 2 : 0);
    total += ringCost;
    next[i] = next[i].map((e, k) => ({
      ...e,
      ring: kind === 9 ? 2 : 1,
      turbo: kind === 9,
      diameter: 2,
      paid: e.paid + (k ? 0 : ringCost),
    }));
  };
  rings.forEach(setRing);
  // Grade-separated ramps join only at their explicit endpoints.
  for (const path of paths) {
    for (const i of path.slice(1, -1)) {
      if (
        net[i]?.some((e) => !occupied.has(pair(i, e.to))) &&
        !endpoints.has(i)
      ) {
        error =
          "Hay un cruce en el interior del enlace. Desplaza la plantilla.";
        preview.bad.push([i, i]);
      }
    }
  }
  for (const ramp of ramps) {
    for (const start of [true, false]) {
      const i = start ? ramp[0] : ramp.at(-1)!,
        other = start ? ramp[1] : ramp.at(-2)!;
      const row = next[i];
      if (!row?.some((e) => isMotorway(e.type))) continue;
      const loop =
        kind === 6 &&
        ramp.length === 6 &&
        Math.abs(paths[0].indexOf(i) - extent) !== s &&
        Math.abs(paths[1].indexOf(i) - extent) !== s;
      const axis = paths.find(
        (p, k) => isMotorway(parts[k].type) && p.includes(i),
      );
      if (!axis) {
        error = "La rampa coincide con otra autovía. Cambia la posición.";
        preview.bad.push([i, i]);
        continue;
      }
      const pos = axis.indexOf(i),
        towardsCenter = pos < extent ? 1 : -1;
      const allowed = axis[pos + (loop ? 1 : -1) * towardsCenter];
      if (start && next[allowed]) {
        next[allowed] = next[allowed].map((e) => {
          if (e.to !== i || !isMotorway(e.type) || e.aux) return e;
          total += cfg.extra;
          return { ...e, aux: -1, paid: e.paid + cfg.extra };
        });
      }
      next[i] = row.map((e) => {
        if (!start && e.to === allowed && isMotorway(e.type) && !e.aux) {
          total += cfg.extra;
          return { ...e, aux: 1, paid: e.paid + cfg.extra };
        }
        if (start && isMotorway(e.type) && e.to !== allowed)
          return { ...e, ban: e.ban | (1 << side(i, other)) };
        if (!start && e.to === other)
          return {
            ...e,
            ban: row.reduce(
              (mask, q) =>
                q.to === allowed ? mask : mask | (1 << side(i, q.to)),
              0,
            ),
          };
        return e;
      });
    }
  }
  error = error || problem(next);
  const west = paths[0][0],
    east = paths[0].at(-1)!,
    south = paths.at(-1)!.at(-1)!;
  const terminals =
    kind < 2 || kind === 7
      ? [west, east, south]
      : [
          west,
          east,
          paths[1].at(-1)!,
          ...([5, 10].includes(kind) ? [] : [paths[1][0]]),
        ];
  const movements: number[][] = [];
  if (!error) {
    // Check with the access restriction lifted only on the boundary stubs.
    const validation: Net = {};
    for (const p of paths)
      for (const i of p)
        validation[i] = next[i].filter((e) => occupied.has(pair(i, e.to)));
    for (const i of terminals)
      validation[i] = validation[i].map((e) => ({ ...e, access: true }));
    for (const i of terminals)
      for (const j of terminals) {
        if (i === j) continue;
        if (kind < 2 || kind === 7) {
          if (
            (i === south && (kind === 1 || j !== east)) ||
            (j === south && (kind === 0 || i !== west))
          )
            continue;
        }
        const p = route(validation, i, j, 0);
        if (!p.length) error = "No se pueden conectar todos los sentidos.";
        else movements.push(p);
      }
    if (
      ramps.some(
        (p) =>
          !movements.some((m) =>
            m.some((a, k) => a === p[0] && m[k + 1] === p[1]),
          ),
      )
    )
      error = "Hay rampas sin conexión válida.";
  }
  return { next, total, preview, error, paths, ramps, movements, terminals };
}
