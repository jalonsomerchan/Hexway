import { cityTraffic } from "./city-stats.ts";
import { safetyLedger } from "./safety.ts";
import { regional } from "./region.ts";
import { cityDevelopment } from "./development.ts";
import { normalize } from "./mobility.ts";
import { defaults } from "./roads.ts";
import { operations } from "./operations.ts";
import type { Save } from "./save.ts";
export function migrate(s: Save): Save {
  s.state.cityTraffic ??= cityTraffic(s.state.time);
  s.state.localDue ??= 0;
  s.state.localCompleted ??= 0;
  if (s.state.ops) s.state.ops.manualClosures ??= {};
  const oldRegion: Partial<ReturnType<typeof regional>> | undefined =
    s.state.region;
  s.state.region = {
    ...regional(),
    tier: s.state.wins ? 2 : 0,
    completedDelay: s.state.delay ?? 0,
    ...oldRegion,
    development: { ...cityDevelopment(), ...oldRegion?.development },
  };
  if (s.version === 2) {
    s.state.ops = {
      ...operations(),
      ...s.state.ops,
      safety: { ...safetyLedger(), ...s.state.ops?.safety },
    };
    for (const m of Object.values(s.state.ops.stats)) {
      m.wear ??= 0;
      m.speedSamples ??= 0;
      m.speedTotal ??= 0;
      m.violations ??= 0;
      m.riskTotal ??= 0;
      m.flowRate ??= 0;
      m.flowTick ??= 0;
    }
    for (const edges of Object.values(s.net))
      for (const e of edges) {
        e.aux ??= 0;
        e.climb ??= false;
        e.turbo ??= false;
        e.toll ??= 0;
        e.approach ??= -1;
        e.raised ??= false;
        e.school ??= false;
        e.guideTo ??= -1;
        e.variableLimit ??= 0;
        e.guardrail ??= false;
      }
    for (const a of s.state.cars)
      if (a.l === -2 && !a.passing) {
        a.l = 0;
        a.visual = 0;
      }
    return s;
  }
  for (const edges of Object.values(s.net))
    for (const e of edges) {
      const old = { ...e };
      Object.assign(e, defaults(e.type), old);
      if (e.type === 14) {
        e.type = 2;
        e.ring = 1;
      }
      normalize(e);
    }
  // Existing surface intersections keep their connectivity via short transition links.
  for (const k in s.net) {
    const i = +k,
      edges = s.net[i],
      highways = edges.filter((a) => a.type === 6);
    if (!highways.length) continue;
    for (const e of edges) {
      if (e.type === 6 && highways.indexOf(e) < 2) continue;
      for (const a of [e, s.net[e.to]?.find((f) => f.to === i)])
        if (a) {
          a.type = 15;
          a.speed = Math.min(a.speed, 65);
          a.mask &= 15;
          a.sidewalk = false;
          a.cross = false;
          a.rule = 0;
          a.ring = 0;
        }
    }
  }
  s.state.ops = operations();
  for (const a of s.state.cars) {
    const edge = s.net[a.p[a.k]]?.find((e) => e.to === a.p[a.k + 1]);
    if (edge) a.l = Math.min(a.l, edge.lanes - 1);
  }
  s.version = 2;
  return s;
}
