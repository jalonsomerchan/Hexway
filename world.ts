import { cfg } from "./config.ts";
// Retain the original 512×512 packed stride and three layers. A real region
// must stop short of that boundary so neighbour arithmetic cannot wrap rows.
export const mapPresets = [
  { n: 128, label: "Clásico", spacing: 20, budget: 10_000 },
  { n: 192, label: "Mediano", spacing: 20, budget: 10_000 },
  { n: 256, label: "Grande clásico", spacing: 20, budget: 10_000 },
  { n: 288, label: "Regional", spacing: 34, budget: 18_000 },
  { n: 384, label: "Enorme", spacing: 48, budget: 24_000 },
  { n: 480, label: "Gigante", spacing: 60, budget: 30_000 },
] as const;
export const defaultMapSize = 288;
export const mapBudget = (n: number) =>
  mapPresets.find((p) => p.n === n)?.budget ?? cfg.budget;
export const layer = 262144,
  X = (i: number) => i % 512,
  Y = (i: number) => Math.floor((i % layer) / 512),
  id = (x: number, y: number) => y * 512 + x,
  Q = (i: number) => X(i) - Math.floor(Y(i) / 2),
  xy = (i: number) => [X(i) + (Y(i) % 2) * 0.5, Y(i) * Math.sqrt(0.75)];
export function dist(a: number, b: number) {
  let x = Q(a) - Q(b),
    y = Y(a) - Y(b);
  return Math.max(Math.abs(x), Math.abs(y), Math.abs(x + y));
}
export function near(i: number) {
  let j = i + (Y(i) % 2);
  return [i + 1, j + 512, j + 511, i - 1, j - 513, j - 512];
}
export function pick(x: number, y: number, n: number) {
  let r = Math.round(y / Math.sqrt(0.75)),
    i = id(Math.round(x - (r & 1) / 2), r);
  return [i, ...near(i)]
    .filter((k) => k >= 0 && X(k) < n && Y(k) < n)
    .sort((a, b) => {
      let d = (k: number) => Math.hypot(x - xy(k)[0], y - xy(k)[1]);
      return d(a) - d(b);
    })[0];
}
export function rand(i: number) {
  let a = Math.imul(i ^ (i >>> 16), 0x45d9f3b);
  a = Math.imul(a ^ (a >>> 16), 0x45d9f3b);
  return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
}
export type City = {
  i: number;
  name: string;
  type: number;
  pop: number;
  capital?: boolean;
};
export const cityRadius = (city: City) => (city.capital ? 11 : cfg.radius);
// Capital selection is deterministic and keeps all original city centers.
// The expanded layout is opt-in so old saves reconstruct identical terrain.
function addCapital(cities: City[], t: Uint8Array, n: number, seed: number) {
  if (!cities.length) return;
  const suitability = (c: City) => {
    let count = 0;
    for (let dy = -9; dy <= 9; dy++)
      for (let dx = -9; dx <= 9; dx++) {
        const x = X(c.i) + dx,
          y = Y(c.i) + dy,
          k = id(x, y);
        if (
          x >= 0 &&
          y >= 0 &&
          x < n &&
          y < n &&
          dist(c.i, k) <= 9 &&
          t[k] <= 3
        )
          count++;
      }
    return count - Math.hypot(X(c.i) - n / 2, Y(c.i) - n / 2) * 0.12;
  };
  const ranked = cities
    .map((c) => ({ c, score: suitability(c) }))
    .sort((a, b) => b.score - a.score || a.c.i - b.c.i);
  const c = ranked[0].c;
  c.capital = true;
  c.pop = 10000 + Math.floor(rand(c.i + seed + 748) * 3000);
  // Preserve natural barriers, rivers and reserves. Grade only the buildable
  // land within the inner footprint; greenery outside remains untouched.
  for (let dy = -9; dy <= 9; dy++)
    for (let dx = -9; dx <= 9; dx++) {
      const x = X(c.i) + dx,
        y = Y(c.i) + dy,
        k = id(x, y);
      if (x >= 0 && y >= 0 && x < n && y < n && dist(c.i, k) <= 9 && t[k] <= 3)
        t[k] = 0;
    }
}
export function generate(seed: number, n: number, expanded = false) {
  if (!Number.isInteger(n) || n < 16 || n >= 512)
    throw new RangeError("Tamaño de región fuera de la cuadrícula");
  const large = n > 256;
  let t = new Uint8Array(layer),
    cities: City[] = [],
    s = seed % 997;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let i = id(x, y),
        u = x + (y & 1) / 2,
        wave = 4 * Math.sin(y * 0.19 + s) + 7 * Math.cos(y * 0.09 + s),
        // Classical seeds are regenerated exactly as before. Large regions have
        // water barriers on more than one corridor, not an isolated river at x72.
        first = u - (large ? n * 0.29 : 72) - wave,
        second = u - n * 0.7 + wave * 1.2,
        v = !large
          ? u - 72 - 4 * Math.sin(y * 0.19 + s) - 7 * Math.cos(y * 0.09 + s)
          : Math.abs(second) < Math.abs(first)
            ? second
            : first,
        h =
          Math.sin(u * 0.19 + s) +
          Math.cos(y * 0.24) +
          0.65 * Math.sin((x + y) * 0.33 + s),
        m =
          Math.cos(u * 0.132 + y * 0.09 + s) +
          Math.sin(y * 0.18 + s) +
          0.35 * Math.cos(x * 0.43);
      t[i] =
        Math.abs(v) < 1.65
          ? 4
          : Math.abs(v) < 3 && h > 1
            ? 6
            : h < -2.18
              ? 5
              : m > 1.82
                ? 3
                : m > 1.5
                  ? 2
                  : h > 2.32
                    ? 7
                    : h > 0.55
                      ? 1
                      : 0;
    }
  let labels = [
    "Valleverde",
    "Puerto Azul",
    "Los Pinos",
    "San Isidro",
    "Miraflores",
    "La Vega",
    "El Roble",
    "Sierra Alta",
    "Buenavista",
    "Ribera",
    "Las Flores",
    "Alameda",
  ];
  if (large) {
    const preset = mapPresets.find((p) => p.n === n);
    const spacing = preset?.spacing ?? Math.max(34, Math.round(n / 8));
    const count = Math.round(26 + ((n - 288) * 10) / 192);
    const margin = 9;
    function valid(i: number) {
      return (
        i >= 0 &&
        X(i) >= margin &&
        X(i) < n - margin &&
        Y(i) >= margin &&
        Y(i) < n - margin &&
        t[i] <= 2 &&
        cities.every((c) => dist(c.i, i) >= spacing)
      );
    }
    function city(i: number) {
      const j = cities.length;
      cities.push({
        i,
        name: labels[j % 12] + (j >= 12 ? " " + Math.floor(j / 12 + 1) : ""),
        type: j % 5,
        pop: 700 + Math.floor(rand(i + seed) * 2100),
      });
      for (let y = -5; y <= 5; y++)
        for (let x = -5; x <= 5; x++) {
          const k = i + id(x, y);
          if (dist(i, k) <= 4) t[k] = 0;
        }
    }
    // Put the first playable connection near the middle of the region and
    // deliberately keep its length close to the map's minimum separation.
    for (let k = 0; k < 5000 && !cities.length; k++) {
      const a = id(
        Math.floor(n * (0.35 + 0.3 * rand(seed + k * 17 + 801))),
        Math.floor(n * (0.35 + 0.3 * rand(seed + k * 23 + 107))),
      );
      if (valid(a)) city(a);
    }
    if (!cities.length) city(id(Math.floor(n / 2), Math.floor(n / 2)));
    const start = cities[0].i;
    for (let k = 0; k < 10000 && cities.length < 2; k++) {
      const a = id(
        X(start) +
          Math.round((rand(seed + k * 71 + 201) - 0.5) * spacing * 2.7),
        Y(start) +
          Math.round((rand(seed + k * 97 + 903) - 0.5) * spacing * 2.7),
      );
      if (valid(a) && dist(start, a) <= spacing * 1.25) city(a);
    }
    // Deterministic rejection sampling leaves more room for long intercity roads.
    for (let k = 0; k < 20000 && cities.length < count; k++) {
      const a = id(
        margin + Math.floor(rand(seed + k * 17 + 3011) * (n - margin * 2)),
        margin + Math.floor(rand(seed + k * 23 + 419) * (n - margin * 2)),
      );
      if (valid(a)) city(a);
    }
    // Geometry always has at least two towns, including unusual seeds where
    // the local terrain has exhausted the random candidate pool.
    if (cities.length < 2)
      outer: for (let y = margin; y < n - margin; y++)
        for (let x = margin; x < n - margin; x++) {
          const a = id(x, y);
          if (dist(start, a) >= spacing) {
            city(a);
            break outer;
          }
        }
    // A compact typed queue avoids allocating 230k boxed list entries. The
    // border check excludes all packed padding; upper layers are never terrain.
    const seen = new Uint8Array(layer),
      queue = new Int32Array(n * n);
    let read = 0,
      write = 1;
    queue[0] = start;
    seen[start] = 1;
    while (read < write) {
      const i = queue[read++];
      for (const j of near(i))
        if (
          j >= 0 &&
          j < layer &&
          X(j) < n &&
          Y(j) < n &&
          t[j] !== 7 &&
          !seen[j]
        ) {
          seen[j] = 1;
          queue[write++] = j;
        }
    }
    if (cities.some((a) => !seen[a.i]))
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) if (t[id(x, y)] === 7) t[id(x, y)] = 1;
    if (expanded) addCapital(cities, t, n, seed);
    return { seed, n, t, cities };
  }
  for (let k = 0; k < 5000 && cities.length < (n * n) / 720; k++) {
    let i =
      (seed === 0 ? [id(60, 51), id(86, 64), id(62, 78), id(36, 64)] : [])[k] ??
      id(
        7 + Math.floor(rand(seed + k * 17) * (n - 14)),
        7 + Math.floor(rand(seed + 123 + k * 23) * (n - 14)),
      );
    if ((k >= 4 && t[i] > 2) || cities.some((c) => dist(c.i, i) < cfg.min))
      continue;
    let j = cities.length;
    cities.push({
      i,
      name: labels[j % 12] + (j >= 12 ? " " + Math.floor(j / 12 + 1) : ""),
      type: j % 5,
      pop: 700 + Math.floor(rand(i + seed) * 2100),
    });
    for (let x = -5; x <= 5; x++)
      for (let y = -5; y <= 5; y++)
        if (dist(i, i + id(x, y)) <= 4) t[i + id(x, y)] = 0;
  }
  // Keep every urban centre in the same buildable component.
  let seen = new Uint8Array(layer),
    queue = [cities[0].i];
  seen[queue[0]] = 1;
  for (let i of queue)
    for (let j of near(i))
      if (j >= 0 && X(j) < n && Y(j) < n && t[j] !== 7 && !seen[j]) {
        seen[j] = 1;
        queue.push(j);
      }
  if (cities.some((a) => !seen[a.i]))
    for (let i = 0; i < t.length; i++) if (t[i] === 7) t[i] = 1;
  if (expanded) addCapital(cities, t, n, seed);
  return { seed, n, t, cities };
}
export type World = ReturnType<typeof generate>;
export class Heap {
  a: number[][] = [];
  push(v: number[]) {
    let a = this.a,
      i = a.length;
    while (i && a[(i - 1) >> 1][0] > v[0]) {
      a[i] = a[(i - 1) >> 1];
      i = (i - 1) >> 1;
    }
    a[i] = v;
  }
  pop() {
    let a = this.a,
      r = a[0],
      v = a.pop()!,
      i = 0;
    if (a.length) {
      while (i * 2 + 1 < a.length) {
        let j = i * 2 + 1;
        if (a[j + 1]?.[0] < a[j][0]) j++;
        if (a[j][0] >= v[0]) break;
        a[i] = a[j];
        i = j;
      }
      a[i] = v;
    }
    return r;
  }
}
