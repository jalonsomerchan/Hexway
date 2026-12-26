import { challenges } from "./challenges.ts";
import { cfg as c } from "./config.ts";
import { key, pair } from "./mobility.ts";
import { rand } from "./world.ts";
import type { Sim, Car } from "./sim.ts";
import { panelAlert, type Edge } from "./roads.ts";
export type Event = {
  i: number;
  j: number;
  kind: number;
  start: number;
  end: number;
  closed: number;
  arrived: number[];
  id: number;
};
export type Metric = {
  day: number;
  history: number[];
  flow: number;
  wait: number;
  wear: number;
  accidents: number;
  lanes: number[];
  queue: number;
  sum: number;
};
export type Command = { action: string; i?: number; j?: number; value: number };
export function operations() {
  return {
    panels: {} as Record<string, number>,
    dispatch: [] as Car[],
    goals: challenges(),
    weather: 0,
    weatherMode: -1,
    until: 0,
    nextWeather: c.weatherInterval,
    frequency: 1,
    autoRepair: false,
    incidents: [] as Event[],
    stats: {} as Record<string, Metric>,
    resolved: 0,
    lastCrash: 0,
    incidentId: 0,
    directions: {} as Record<string, { owner: number; until: number }>,
    servedRamp: 0,
    servedZone: 0,
    condition: 100,
  };
}
export type Ops = ReturnType<typeof operations>;
export function metric(op: Ops, i: number, j: number, t: number) {
  const day = Math.floor((t * 7) / c.week);
  const m = (op.stats[key(i, j)] ??= {
    day,
    history: [],
    flow: 0,
    wait: 0,
    wear: 0,
    accidents: 0,
    lanes: [],
    queue: 0,
    sum: 0,
  });
  if (m.day !== day) {
    m.history.push(m.flow);
    m.history = m.history.slice(-7);
    m.day = day;
    m.flow = 0;
  }
  return m;
}
export function command(sim: Sim, { action, i = 0, j = 0, value }: Command) {
  const { state: s, net } = sim,
    o = s.ops,
    t = s.time;
  if (action === "weather" && sim.free) {
    o.weatherMode = value;
    o.weather = Math.max(value, 0);
    o.until = 0;
    o.nextWeather = t + c.weatherInterval;
    return;
  }
  if (action === "frequency") {
    o.frequency = value;
    o.nextWeather = t + c.weatherInterval / value;
    return;
  }
  if (action === "auto") {
    o.autoRepair = !!value;
    return;
  }
  const e = net[i]?.find((a) => a.to === j);
  if (!e) return;
  const existing = o.incidents.find((a) => pair(a.i, a.j) === pair(i, j));
  if (action === "clear" && sim.free && existing) {
    existing.end = t;
    existing.start = Math.min(t, existing.start);
    tick(sim);
    return;
  }
  if (existing || action === "clear") return;
  const work = action === "work" || action === "later";
  if (!work && !sim.free && action !== "random") return;
  const cost = work ? c.repair * (value === 2 ? 2 : 1) : 0;
  if (!sim.free && cost > s.cash) return;
  if (!sim.free) {
    s.cash -= cost;
    s.spent += cost;
  }
  const day = c.week / 7,
    start = action === "later" ? t + (day - (t % day)) : t;
  const ev: Event = {
    i,
    j,
    id: ++o.incidentId,
    kind: work ? 2 : value - 1,
    closed: value === 2 ? 99 : 1,
    start,
    end: start + (work ? c.workSeconds : value === 2 ? c.major : c.minor),
    arrived: [],
  };
  o.incidents.push(ev);
  if (!work) {
    o.lastCrash = t;
    metric(o, i, j, t).accidents++;
  }
  if (start <= t) activate(sim, ev);
}
function activate(sim: Sim, ev: Event) {
  const { i, j, closed } = ev,
    s = sim.state;
  sim.blocked[pair(i, j)] = closed;
  sim.divert(i, j);
  if (ev.kind === 2) return;
  const bases = sim.w.cities.filter((b) => sim.net[b.i]);
  for (let v of ev.kind ? [6, 7, 8] : [6, 8]) {
    let best: number[] = [];
    for (const b of bases) {
      let p = sim.path(b.i, i, v);
      if (p.length && (!best.length || p.length < best.length)) best = p;
    }
    if (!best.length) continue;
    if (!sim.free) {
      s.cash -= c.service;
      s.spent += c.service;
    }
    if (best.length === 1) {
      respond(sim, ev.id, v);
      continue;
    }
    s.ops.dispatch.push({
      id: ++s.seq,
      p: best,
      x: 0,
      s: 0,
      l: 0,
      k: 0,
      born: s.time,
      v,
      wait: 0,
      rescue: ev.id,
    });
  }
}
export function respond(sim: Sim, id: number, v: number) {
  const s = sim.state,
    ev = s.ops.incidents.find((a) => a.id === id);
  if (!ev || ev.arrived.includes(v)) return;
  ev.arrived.push(v);
  ev.end = Math.min(
    ev.end,
    Math.max(s.time + 2, ev.end - c.rescueBonus[v - 6]),
  );
}
export function hour(t: number) {
  return (((t * 7) / c.week) * 24) % 24;
}
export function direction(e: Edge, i: number, t: number) {
  const h = hour(t),
    active =
      e.startHour < e.endHour
        ? h >= e.startHour && h < e.endHour
        : h >= e.startHour || h < e.endHour;
  return active === e.forward ? i : e.to;
}
export function reversible(
  op: Ops,
  i: number,
  e: Edge,
  t: number,
  occupied: boolean,
) {
  const wanted = direction(e, i, t),
    k = pair(i, e.to);
  let d = (op.directions[k] ??= { owner: wanted, until: 0 });
  if (d.owner !== wanted) {
    if (!d.until) d.until = t + c.clearance;
    if (d.until <= t && !occupied) {
      d.owner = wanted;
      d.until = 0;
    }
  } else d.until = 0;
  return !d.until && d.owner === i;
}
export function record(o: Ops, a: Car, t: number) {
  const i = a.p[a.k],
    j = a.p[a.k + 1],
    m = metric(o, i, j, t);
  m.flow++;
  m.wear = Math.min(
    100,
    m.wear + (a.v === 2 || a.v === 3 ? c.wearHeavy : c.wearCar),
  );
}
export function tick(sim: Sim) {
  const s = sim.state,
    o = s.ops,
    t = s.time;
  for (const ev of [...o.incidents]) {
    const { i, j } = ev,
      k = pair(i, j);
    if (t >= ev.end || !sim.net[i]?.some((e) => e.to === j)) {
      if (ev.kind === 2 && t >= ev.end) {
        metric(o, i, j, t).wear = 0;
        metric(o, j, i, t).wear = 0;
      }
      if (
        ev.kind !== 2 &&
        ev.arrived.length &&
        t - ev.start < (ev.kind ? c.major : c.minor) * 0.9
      )
        o.resolved++;
      o.incidents.splice(o.incidents.indexOf(ev), 1);
      delete sim.blocked[k];
      sim.cache.clear();
      s.cars = s.cars.filter((a) => a.rescue !== ev.id);
    } else if (t >= ev.start && !sim.blocked[k]) activate(sim, ev);
  }
  if (o.dispatch.length)
    o.dispatch = o.dispatch.filter((a) => {
      if (!o.incidents.some((ev) => ev.id === a.rescue)) return false;
      const [i, j] = a.p;
      if (!sim.net[i]?.some((e) => e.to === j)) return false;
      if (
        s.cars.some(
          (b) =>
            b.p[b.k] === i &&
            b.p[b.k + 1] === j &&
            b.l === a.l &&
            b.x < c.gap * c.weatherGap[o.weather],
        )
      )
        return true;
      s.cars.push(a);
      return false;
    });
  if (o.weatherMode === -1) {
    if (o.until && o.until <= t) {
      o.weather = 0;
      o.until = 0;
    }
    if (t >= o.nextWeather) {
      o.weather = rand(sim.w.seed + Math.floor(t)) < 0.65 ? 1 : 2;
      o.until = t + c.weatherSeconds;
      o.nextWeather = t + c.weatherInterval / o.frequency;
    }
  }
}
export function sample(sim: Sim) {
  const s = sim.state,
    o = s.ops,
    t = s.time;
  let worst = 0,
    repair: number[] = [];
  o.panels = {};
  for (const [i, e] of sim.panels)
    o.panels[key(i, e.to)] = panelAlert(sim.net, i, e, sim.load, sim.blocked);
  for (const [k, m] of Object.entries(o.stats)) {
    const [i, j] = k.split("-").map(Number);
    if (!sim.net[i]?.some((e) => e.to === j)) {
      delete o.stats[k];
      continue;
    }
    metric(o, i, j, t);
    m.sum = m.queue = 0;
    m.lanes = [];
    m.wear = Math.min(100, m.wear + c.wearTime);
    if (m.wear > worst) {
      worst = m.wear;
      repair = [i, j];
    }
  }
  o.condition = 100 - worst;
  if (
    o.autoRepair &&
    worst >= c.repairAt &&
    !o.incidents.some((a) => a.kind === 2)
  )
    command(sim, { action: "later", value: 1, i: repair[0], j: repair[1] });
  let candidate: Car | undefined;
  for (const a of s.cars) {
    if (a.v === 5) continue;
    const m = metric(o, a.p[a.k], a.p[a.k + 1], t);
    const l = Math.max(0, a.l);
    m.lanes[l] = (m.lanes[l] || 0) + 1;
    m.sum += a.s;
    if (a.s < 4) {
      m.queue++;
      m.wait++;
    }
    if (
      a.v < 4 &&
      !a.rescue &&
      a.s > 10 &&
      (!candidate || rand(a.id + Math.floor(t)) < 0.1)
    )
      candidate = a;
  }
  if (candidate && t - o.lastCrash > c.cooldown && !o.incidents.length) {
    const a = candidate,
      i = a.p[a.k],
      j = a.p[a.k + 1],
      m = metric(o, i, j, t);
    const risk =
      c.crashChance *
      (1 +
        m.queue * 0.25 +
        o.weather * 0.25 +
        m.wear / 100 +
        sim.net[i].length * 0.1);
    if (rand(sim.w.seed + Math.floor(t) * 217) < risk)
      command(sim, {
        action: "random",
        i,
        j,
        value: rand(a.id + sim.w.seed) < 0.22 ? 2 : 1,
      });
  }
}
