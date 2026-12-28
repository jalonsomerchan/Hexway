import {
  roadProfile,
  directionalTraffic,
  recentVolume,
  volumeSmoothing,
  wearForVehicle,
} from "./road-classes.ts";
import { refreshFacilities } from "./region.ts";
import { alternative } from "./challenges.ts";
import {
  safetyLedger,
  posted,
  riskFactor,
  junctionVisibility,
} from "./safety.ts";
import { spacing } from "./passing.ts";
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
  cause?: string;
  loss?: number;
  project?: number; // capital works sharing the same finish time
  started?: boolean;
  managed?: boolean; // player made an active intervention
  interactive?: boolean; // new incidents use manual tow dispatch
  tow?: "team" | "external";
  towDue?: number; // local response when no reachable dispatch base exists
  detour?: boolean;
  flowIds?: number[]; // bounded, distinct vehicles actually served during the incident
  rerouted?: number;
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
  speedSamples?: number;
  speedTotal?: number;
  violations?: number;
  riskTotal?: number;
  flowRate?: number; // EMA of motor-vehicle passages per simulated second
  flowTick?: number;
};
export type Command = {
  action: string;
  i?: number;
  j?: number;
  value: number;
  cause?: string;
  links?: [number, number][];
  incidentId?: number;
};
export function operations() {
  return {
    safety: safetyLedger(),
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
    manualClosures: {} as Record<string, boolean>,
    stats: {} as Record<string, Metric>,
    resolved: 0,
    assistanceTeams: 0,
    responseBonuses: 0,
    incidentTraffic: 0,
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
    speedSamples: 0,
    speedTotal: 0,
    violations: 0,
    riskTotal: 0,
    flowRate: 0,
    flowTick: 0,
  });
  if (m.day !== day) {
    m.history.push(m.flow);
    m.history = m.history.slice(-7);
    m.day = day;
    m.flow = 0;
  }
  return m;
}
export function activeTeams(o: Ops) {
  return o.incidents.filter(e=>e.kind!==2 && e.tow==="team").length;
}
export function hireCost(time:number) {
  return Math.max(1,Math.ceil(c.assistanceWeekly*(1-(time%c.week)/c.week)));
}
export function towStatus(o:Ops, ev:Event) {
  return ev.arrived.includes(8) ? "arrived" : ev.tow !== undefined ||
    o.dispatch.some(a=>a.rescue===ev.id && a.v===8) ? "sent" : "waiting";
}
export function canPartiallyOpen(net:import("./roads.ts").Net, ev:Event) {
  const capacity=Math.max(net[ev.i]?.find(e=>e.to===ev.j)?.lanes??0,net[ev.j]?.find(e=>e.to===ev.i)?.lanes??0);
  return capacity>1 && (ev.kind===0 || ev.arrived.includes(6) || ev.arrived.includes(8));
}
export function command(
  sim: Sim,
  { action, i = 0, j = 0, value, cause, links, incidentId }: Command,
) {
  const { state: s, net } = sim,
    o = s.ops,
    t = s.time;
  if (action === "roadClosure") {
    sim.setRoadClosures(links ?? [[i,j]], !!value);
    return;
  }
  if(action==="assistanceTeams"){
    if(!Number.isInteger(value)||value<activeTeams(o)||value<0||value>c.assistanceMax)return;
    const cost=Math.max(0,value-o.assistanceTeams)*hireCost(t);
    if(!sim.free&&cost>s.cash)return;
    if(!sim.free){s.cash-=cost;s.spent+=cost;}
    o.assistanceTeams=value;
    return;
  }
  if(["incidentTow","incidentLanes","incidentDetour"].includes(action)){
    const ev=o.incidents.find(e=>e.id===incidentId&&e.kind!==2&&e.start<=t&&t<e.end);
    if(!ev || !net[ev.i]?.some(e=>e.to===ev.j))return;
    if(action==="incidentTow"){
      if(towStatus(o,ev)!=="waiting" || s.cars.some(a=>a.rescue===ev.id&&a.v===8))return;
      const team=activeTeams(o)<o.assistanceTeams;
      const cost=team?0:c.externalTow;
      if(!sim.free&&s.cash<cost)return;
      if(!sim.free){s.cash-=cost;s.spent+=cost;}
      ev.tow=team?"team":"external";
      ev.managed=true;
      if(!dispatchRescue(sim,ev,8))ev.towDue=t+(team?c.teamLocalArrival:c.externalLocalArrival);
    }else if(action==="incidentLanes"){
      if(value!==1&&value!==99)return;
      if(value===1&&!canPartiallyOpen(net,ev))return;
      if(ev.closed===value)return;
      ev.closed=value;ev.managed=true;
      sim.refreshBlocked();sim.cache.clear();
      if(value===99)sim.divert(ev.i,ev.j,ev);
    }else{
      if(value!==0&&value!==1 || !!ev.detour===!!value)return;
      ev.detour=!!value;ev.managed=true;
      sim.refreshBlocked();sim.cache.clear();
      if(ev.detour)sim.divert(ev.i,ev.j,ev);
    }
    return;
  }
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
  const existing = o.incidents.find(
    (a) =>
      pair(a.i, a.j) === pair(i, j) &&
      (action !== "finishConstruction" || a.project !== undefined),
  );
  if (
    (action === "clear" || action === "finishConstruction") &&
    sim.free &&
    existing
  ) {
    for (const ev of o.incidents)
      if (
        ev === existing ||
        (existing.project && ev.project === existing.project)
      ) {
        ev.end = t;
        ev.start = Math.min(t, ev.start);
      }
    tick(sim);
    return;
  }
  if (existing || action === "clear" || action === "finishConstruction") return;
  const work = action === "work" || action === "later";
  if(!work&&action!=="incident"&&action!=="random")return;
  if(value!==1&&value!==2)return;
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
    ev.interactive = true;
    ev.flowIds = [];
    o.lastCrash = t;
    ev.cause = cause ?? "Incidencia vial";
    ev.loss = c.accidentLoss[ev.kind] ?? c.accidentLoss[0];
    o.safety.accidents++;
    o.safety.weeklyCrashes++;
    o.safety.losses += ev.loss;
    o.safety.lastLoss = ev.loss;
    o.safety.lastCause = ev.cause;
    if (!sim.free) {
      s.cash -= ev.loss;
      s.spent += ev.loss;
    }
    metric(o, i, j, t).accidents++;
  }
  if (start <= t) activate(sim, ev);
}
function activate(sim: Sim, ev: Event) {
  const { i, j } = ev;
  ev.started = true;
  sim.refreshBlocked();
  sim.divert(i,j,ev);
  if (ev.kind === 2) return;
  // Safety services respond automatically. Recovery is a decision for the
  // player, never an extra automatic bill. Older saves retain in-flight units.
  for(const v of ev.kind ? [6,7] : [6]) dispatchRescue(sim,ev,v);
}
function dispatchRescue(sim:Sim,ev:Event,v:number) {
  const s=sim.state;
  let best:number[]=[];
  for(const b of sim.w.cities) if(sim.net[b.i])
    for(const endpoint of [ev.i,ev.j]){
      const p=sim.path(b.i,endpoint,v);
      if(p.length&&(!best.length||p.length<best.length)) best=p;
    }
  if(!best.length)return false;
  if(best.length===1){respond(sim,ev.id,v);return true;}
  s.ops.dispatch.push({id:++s.seq,p:best,x:0,s:0,l:0,k:0,born:s.time,v,wait:0,rescue:ev.id});
  return true;
}
export function respond(sim: Sim, id: number, v: number) {
  const s = sim.state, ev = s.ops.incidents.find(a=>a.id===id);
  if (!ev || ev.arrived.includes(v)) return;
  ev.arrived.push(v);
  if(v===8 && ev.tow){
    ev.towDue=undefined;
    ev.end=Math.min(ev.end,s.time+(ev.tow==="team"?c.teamClearance:c.externalClearance));
  }else ev.end=Math.min(ev.end,Math.max(s.time+2,ev.end-c.rescueBonus[v-6]));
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
export function record(o: Ops, a: Car, t: number, edge?: Edge, incidents: Event[] = []) {
  const i = a.p[a.k],
    j = a.p[a.k + 1],
    m = metric(o, i, j, t);
  m.flow++;
  if (a.v < 4 && !a.rescue) {
    m.flowTick = (m.flowTick ?? 0) + 1;
    for(const ev of incidents){
      if(ev.kind===2||t<ev.start||t>=ev.end)continue;
      const rerouted=a.incidentDetour===ev.id && pair(i,j)!==pair(ev.i,ev.j);
      const passing=pair(i,j)===pair(ev.i,ev.j)&&a.l>=ev.closed;
      if(!rerouted&&!passing)continue;
      const ids=ev.flowIds??=[];
      if(!ids.includes(a.id)&&ids.length<100){
        ids.push(a.id);
        o.incidentTraffic++;
        if(rerouted)ev.rerouted=(ev.rerouted??0)+1;
      }
      if(rerouted)a.incidentDetour=undefined;
    }
  }
  m.wear = Math.min(
    100,
    m.wear +
      wearForVehicle(a.v) *
        (edge ? roadProfile(edge.type).wear : 1),
  );
}
export function tick(sim: Sim) {
  const s = sim.state,
    o = s.ops,
    t = s.time;
  let reopened = false,
    constructionFinished = false;
  const finished: number[] = [];
  for (const ev of [...o.incidents]) {
    const { i, j } = ev;
    if(ev.kind!==2&&t<ev.end&&ev.tow&&!ev.arrived.includes(8)){
      if(ev.towDue!==undefined&&t>=ev.towDue)respond(sim,ev.id,8);
      // A demolished access road can cancel a queued truck. A local recovery
      // crew takes over instead of wasting the player's paid contract.
      else if(ev.towDue===undefined&&!o.dispatch.some(a=>a.rescue===ev.id&&a.v===8)&&!s.cars.some(a=>a.rescue===ev.id&&a.v===8))
        ev.towDue=t+(ev.tow==="team"?c.teamLocalArrival:c.externalLocalArrival);
    }
    if (t >= ev.end || !sim.net[i]?.some((e) => e.to === j)) {
      if (ev.kind === 2 && t >= ev.end) {
        metric(o, i, j, t).wear = 0;
        metric(o, j, i, t).wear = 0;
      }
      if (
        ev.kind !== 2 &&
        (!ev.interactive || ev.managed) &&
        t>=ev.end && sim.net[i]?.some(e=>e.to===j) &&
        ev.arrived.length &&
        t - ev.start < (ev.kind ? c.major : c.minor) * 0.9
      )
        o.resolved++;
      if(ev.kind!==2&&t>=ev.end&&sim.net[i]?.some(e=>e.to===j)&&ev.managed&&(ev.flowIds?.length??0)>=c.responseTrafficTarget&&!sim.free){
        const reward=c.responseReward[ev.kind]??0;
        s.cash+=reward;s.earned+=reward;o.responseBonuses+=reward;
      }
      o.incidents.splice(o.incidents.indexOf(ev), 1);
      reopened = true;
      if (ev.project !== undefined) {
        constructionFinished = true;
        finished.push(i, j);
      }
      if(ev.kind!==2){
        s.cars=s.cars.filter(a=>a.rescue!==ev.id);
        for(const a of s.cars)if(a.incidentDetour===ev.id)a.incidentDetour=undefined;
      }
    } else if (t >= ev.start && !ev.started) activate(sim, ev);
  }
  if (reopened) {
    sim.refreshBlocked();
    sim.cache.clear();
    if (constructionFinished) {
      refreshFacilities(sim);
      if (
        !sim.free &&
        !o.goals.alternative &&
        alternative(sim.net, sim.w, finished, sim.blocked)
      )
        o.goals.alternative = true;
    }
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
    const edge = sim.net[i]?.find((e) => e.to === j);
    if (!edge) {
      delete o.stats[k];
      continue;
    }
    metric(o, i, j, t);
    m.sum = m.queue = 0;
    m.lanes = [];
    m.flowRate =
      (m.flowRate ?? 0) * (1 - volumeSmoothing) +
      (m.flowTick ?? 0) * volumeSmoothing;
    m.flowTick = 0;
    m.wear = Math.min(100, m.wear + c.wearTime * roadProfile(edge.type).wear);
    if (m.wear > worst) {
      worst = m.wear;
      repair = [i, j];
    }
  }
  o.condition = 100 - worst;
  if (
    o.autoRepair &&
    worst >= c.repairAt &&
    !o.incidents.some((a) => a.kind === 2 && a.project === undefined)
  )
    command(sim, { action: "later", value: 1, i: repair[0], j: repair[1] });
  let candidate: { car: Car; risk: number; cause: string } | undefined;
  let totalRisk = 0,
    exposure = 0;
  // One bounded occupancy pass per simulated second, not per vehicle per tick.
  const rows = new Map<string, Car[]>();
  for (const a of s.cars) {
    if (a.v >= 4) continue;
    const k = key(a.p[a.k], a.p[a.k + 1]) + "-" + a.l;
    const row = rows.get(k);
    if (row) row.push(a);
    else rows.set(k, [a]);
  }
  const leaders = new Map<number, Car>();
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    for (let n = 0; n < row.length - 1; n++) leaders.set(row[n].id, row[n + 1]);
  }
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
    if (a.v < 4 && !a.rescue) {
      const i = a.p[a.k],
        j = a.p[a.k + 1],
        e = sim.net[i]?.find((f) => f.to === j);
      if (!e) continue;
      exposure++;
      const urban = sim.urban.has(i) || sim.urban.has(j);
      const out = sim.net[j]?.find((f) => f.to === a.p[a.k + 2]);
      const junction = (sim.net[j]?.length ?? 0) > 2 && a.x > 0.6 && !!out;
      const rule = (e.approach ?? -1) >= 0 ? e.approach : (out?.rule ?? 0);
      const vis = junctionVisibility(sim.w, sim.net, i, j, urban, a.p[a.k + 2]);
      const lead = leaders.get(a.id);
      const gap = lead ? lead.x - a.x : Infinity;
      const desiredGap = lead ? spacing(a, lead, o.weather) * 1.4 : 0;
      const gapRisk =
        lead && gap < desiredGap
          ? Math.min(
              2,
              ((1 - gap / desiredGap) * a.s) / 25 +
                Math.max(0, a.s - lead.s) / 25,
            )
          : 0;
      const brakingRisk = a.hardBrake ?? 0;
      a.hardBrake = 0;
      const risk = riskFactor(
        e,
        a.s,
        urban,
        o.weather,
        m.wear,
        rule,
        vis,
        junction,
        gapRisk + brakingRisk,
        a.l,
        sim.load[key(i, j)] || 0,
        recentVolume(m.flowRate),
      );
      m.speedSamples = (m.speedSamples ?? 0) + 1;
      m.speedTotal = (m.speedTotal ?? 0) + a.s;
      m.violations =
        (m.violations ?? 0) +
        Number(a.s > posted(e, a.l, o.weather, sim.load[key(i, j)] || 0) + 1);
      m.riskTotal = (m.riskTotal ?? 0) + risk;
      if (a.s > 8 && !(sim.blocked[pair(i, j)] ?? 0)) {
        const cause =
          a.s > posted(e, a.l, o.weather, sim.load[key(i, j)] || 0) + 3
            ? "Exceso de velocidad"
            : directionalTraffic(
                  e,
                  sim.load[key(i, j)] || 0,
                  recentVolume(m.flowRate),
                ).ratio > 1.15
              ? "Saturación de una vía de baja capacidad"
              : junction && rule !== 1 && rule !== 3
                ? "Cruce y visibilidad"
                : urban && a.s > 40
                  ? "Velocidad urbana"
                  : m.wear>=c.repairAt
                    ? "Firme degradado"
                    : o.weather
                    ? "Meteorología y frenado"
                    : gapRisk + brakingRisk > 0.3
                      ? "Distancia de seguridad y frenado"
                      : "Riesgo vial";
        totalRisk += risk;
        if (!candidate || rand(a.id + Math.floor(t) * 137) < risk / totalRisk)
          candidate = { car: a, risk, cause };
      }
    }
  }
  o.safety.exposure += exposure;
  o.safety.weeklyExposure += exposure;
  if (
    candidate &&
    t - o.lastCrash > c.cooldown &&
    o.incidents.filter((e) => e.kind !== 2).length < 2
  ) {
    const { car: a, risk, cause } = candidate;
    const i = a.p[a.k],
      j = a.p[a.k + 1];
    // Saturating exposure prevents a large network from creating a crash every tick.
    const chance = Math.min(
      c.crashChanceCap,
      (c.crashChance * totalRisk) / Math.sqrt(Math.max(1, exposure)),
    );
    if (rand(sim.w.seed + Math.floor(t) * 217) < chance)
      command(sim, {
        action: "random",
        i,
        j,
        value:
          rand(a.id + sim.w.seed + Math.floor(t)) <
          Math.min(0.35, 0.06 + risk * 0.035)
            ? 2
            : 1,
        cause,
      });
  }
}
