import { cfg as c } from "./config.ts";
import type { Sim } from "./sim.ts";
import { route, type Net } from "./roads.ts";
import { pair } from "./mobility.ts";
import type { World } from "./world.ts";
export const bonusNames = [
  "Reducir la espera media un 15 %",
  "Reducir el tiempo medio un 10 %",
  "Completar viajes por rampas",
  "Resolver una incidencia a tiempo",
  "Mantener la red en buen estado",
  "Abrir una alternativa entre ciudades",
  "Completar viajes por zonas reguladas",
];
export const challenges = () => ({
  won: [] as number[],
  baseDelay: 0,
  baseTime: 0,
  delay: 0,
  elapsed: 0,
  done: 0,
  ramps: 0,
  zones: 0,
  resolved: 0,
  alternative: false,
});
export function alternative(
  net: Net,
  w: World,
  changed: number[],
  blocked: Record<string, number> = {},
) {
  if (!changed.some((i) => net[i]?.length >= 3)) return false;
  const towns = w.cities.filter((a) => net[a.i]);
  for (const b of towns.slice(1)) {
    const p = route(net, towns[0].i, b.i, 0, {}, -1, blocked);
    if (!p.length) continue;
    const cut: Record<string, number> = { ...blocked };
    for (let k = 1; k < p.length; k++) cut[pair(p[k - 1], p[k])] = 99;
    if (route(net, towns[0].i, b.i, 0, {}, -1, cut).length) return true;
  }
  return false;
}
export function bonus(sim: Sim) {
  if (sim.free) return;
  const s = sim.state,
    o = s.ops,
    g = o.goals,
    done = s.done - g.done,
    avg = (s.seconds - g.elapsed) / Math.max(done, 1),
    delay = (s.delay - g.delay) / Math.max(done, 1);
  const checks = [
    done >= 10 && g.baseDelay > 1 && delay < g.baseDelay * 0.85,
    done >= 10 && g.baseTime > 0 && avg < g.baseTime * 0.9,
    o.servedRamp - g.ramps >= 5,
    o.resolved > g.resolved,
    done >= 30 && o.condition >= 90,
    g.alternative,
    o.servedZone - g.zones >= 5,
  ];
  checks.forEach((v, i) => {
    if (v && !g.won.includes(i)) {
      g.won.push(i);
      s.earned += c.bonus;
      s.cash += c.bonus;
    }
  });
  if (s.time >= s.week * c.week)
    o.goals = {
      ...challenges(),
      baseDelay: delay,
      baseTime: avg,
      elapsed: s.seconds,
      delay: s.delay,
      done: s.done,
      ramps: o.servedRamp,
      zones: o.servedZone,
      resolved: o.resolved,
    };
}
