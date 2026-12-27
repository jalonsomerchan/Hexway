import { type Net } from "./roads.ts";
import { dist, rand, layer, id, X, Y, type World } from "./world.ts";
export type Crossing = {
  i: number;
  j: number;
  at: number;
  start: number;
  raised: boolean;
};
export const duration = 1.6;
export function chooseCrossing(
  net: Net,
  w: World,
  origin: number,
  seq: number,
  time: number,
): Crossing | undefined {
  const choices: Crossing[] = [];
  // Bounded 91-cell neighbourhood instead of scanning thousands of roads
  // every time a pedestrian needs a crossing.
  for (
    let y = Math.max(0, Y(origin) - 5);
    y <= Math.min(w.n - 1, Y(origin) + 5);
    y++
  )
    for (
      let x = Math.max(0, X(origin) - 5);
      x <= Math.min(w.n - 1, X(origin) + 5);
      x++
    ) {
      const i = id(x, y);
      if (!net[i] || dist(i, origin) > 5) continue;
      for (const e of net[i]) {
        const j = e.to;
        if (j < i || j >= layer || [6, 8, 9, 11, 12, 13, 24].includes(e.type))
          continue;
        const back = net[j]?.find((f) => f.to === i);
        if (!back) continue;
        const separated = e.overpass || back.overpass;
        const marked = e.cross || e.raised || e.overpass,
          reverse = back.cross || back.raised || back.overpass;
        if (
          !separated &&
          !marked &&
          !reverse &&
          (e.barrier ||
            back.barrier ||
            e.median ||
            back.median ||
            e.guardrail ||
            back.guardrail)
        )
          continue;
        if (marked && reverse && !separated)
          choices.push({ i, j, at: 21 / 32, start: time, raised: false });
        choices.push({
          i,
          j,
          at: marked ? 11 / 32 : reverse ? 21 / 32 : 0.5,
          start: time,
          raised: separated,
        });
      }
    }
  const signs = choices.filter((a) => a.at !== 0.5),
    pool = signs.length ? signs : choices;
  return pool[Math.floor(rand(seq * 79) * pool.length)];
}
