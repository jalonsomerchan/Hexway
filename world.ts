import { cfg } from "./config.ts";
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
export function generate(seed: number, n: number) {
  let t = new Uint8Array(layer),
    cities: { i: number; name: string; type: number; pop: number }[] = [],
    s = seed % 997;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let i = id(x, y),
        u = x + (y & 1) / 2,
        v = u - 72 - 4 * Math.sin(y * 0.19 + s) - 7 * Math.cos(y * 0.09 + s),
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
