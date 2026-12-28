import { activeCityTraffic } from "./city-stats.ts";
import { driver, posted } from "./safety.ts";
import { accessibility } from "./mobility.ts";
import { command } from "./operations.ts";
import { Sim } from "./sim.ts";
import { cfg } from "./config.ts";
let sim: Sim,
  speed = 0,
  demand = 1,
  last = performance.now(),
  acc = 0;
let lastStats = -1,
  lost = 0,
  inspected = -1;
function send(save = false, exit = false, modified = false) {
  let { cars, ...s } = sim.state;
  const second = Math.floor(s.time);
  const refresh = save || second !== lastStats;
  lastStats = second;
  postMessage({
    s: {
      ...s,
      cityTraffic: {
        since: s.cityTraffic.since,
        sites: refresh ? s.cityTraffic.sites : null,
      },
      ops: { ...s.ops, stats: refresh ? s.ops.stats : null },
      region: {
        ...s.region,
        flows: refresh ? s.region.flows : null,
        returns: [],
      },
    },
    exit,
    modified,
    lost,
    cityActive: refresh ? activeCityTraffic(cars, s.time) : null,
    net: save ? sim.net : null,
    cities: sim.w.cities,
    trip:
      inspected < 0
        ? null
        : (() => {
            const a = sim.state.cars.find((a) => a.id === inspected);
            return a
              ? {
                  id: a.id,
                  origin: a.origin ?? a.p[0],
                  destination: a.p.at(-1)!,
                  route: a.p.slice(a.k),
                  v: a.v,
                  speed: a.s,
                  profile: a.v < 4 && !a.rescue ? driver(a.id) : undefined,
                  limit: (() => {
                    const e = sim.net[a.p[a.k]]?.find(
                      (e) => e.to === a.p[a.k + 1],
                    );
                    return e
                      ? posted(
                          e,
                          a.l,
                          s.ops.weather,
                          sim.load[a.p[a.k] + "-" + a.p[a.k + 1]] || 0,
                        )
                      : undefined;
                  })(),
                }
              : null;
          })(),
    density: sim.density,
    cars: cars.map((a) => [
      a.id,
      a.p[a.k],
      a.p[a.k + 1],
      a.x,
      a.v,
      a.visual ?? a.l,
      a.s,
      a.p[a.k - 1] ?? -1,
      a.p[a.k + 2] ?? -1,
      a.arc ?? -1,
      a.inner ?? 0,
      a.exitLane ?? 0,
    ]),
    save: save ? sim.state : null,
  });
}
onmessage = ({ data: d }) => {
  lost = 0;
  if (d.w) sim = new Sim(d.w, d.net, d.free, d.state);
  else if (d.net) {
    if (
      d.changed.some((i: number) =>
        sim.net[i]?.some(
          (e, k) => d.net[i]?.[k] && e.zone !== d.net[i][k].zone,
        ),
      )
    ) {
      const towns = sim.w.cities.map((a) => a.i).filter((i) => sim.net[i]);
      for (let v = 0; v < 5; v++) {
        const before = accessibility(sim.net, towns, v),
          after = accessibility(d.net, towns, v);
        if ([...before].some((k) => !after.has(k))) {
          lost = v + 1;
          break;
        }
      }
    }
    sim.edit(d.net, d.price, d.changed, d.construction ?? false);
  } else if (d.work) {
    if (sim.free || sim.state.cash >= d.work.length * cfg.repair)
      for (const [i, j] of d.work)
        command(sim, { action: d.later ? "later" : "work", i, j, value: 1 });
  } else if (d.command?.action === "compare") sim.captureComparison();
  else if (d.command) command(sim, d.command);
  if (d.inspect !== undefined) inspected = d.inspect;
  speed = d.speed ?? speed;
  demand = d.demand ?? demand;
  send(d.save, d.exit, !!(d.changed || d.command || d.work));
  lost = 0;
};
setInterval(() => {
  let now = performance.now();
  acc += Math.min(0.25, (now - last) / 1000) * speed;
  last = now;
  if (!sim || !speed) return;
  while (acc >= cfg.step) {
    sim.step(demand);
    acc -= cfg.step;
    if (sim.state.bad >= cfg.grace) {
      speed = 0;
      break;
    }
  }
  send();
}, 50);
