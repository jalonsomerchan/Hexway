import { isMotorway } from "./config.ts";
import { intercityCenters, urbanOwners } from "./urban-zones.ts";
import { wearSpeedFactor } from "./road-classes.ts";
import { roadComponents } from "./spatial.ts";
import {
  activeClosures,
  constructionPlan,
  constructionEvents,
} from "./construction.ts";
import {
  greenLight,
  priorityRank,
  physical,
  posted,
  urbanTiles,
  safetyLedger,
} from "./safety.ts";
import { bend, section, turnAngle } from "./geometry.ts";
import { consider, spacing, preferred, type Pass } from "./passing.ts";
import { alternative, bonus } from "./challenges.ts";
import {
  operations,
  tick,
  sample,
  record,
  respond,
  reversible,
} from "./operations.ts";
import {
  ringReservation,
  ringLane,
  laneOK,
  pair,
  slowLaneVehicle,
} from "./mobility.ts";
import { chooseCrossing, duration, type Crossing } from "./crossings.ts";
import { settle } from "./economy.ts";
import { cityTraffic, recordCityTraffic } from "./city-stats.ts";
import {
  cityDevelopment,
  siteTrip,
  siteWeight,
  recordRegionalTrip,
  applyCityGrowth, populationDemand,
} from "./development.ts";
import { cfg as c } from "./config.ts";
import { type Net, type Edge, walkable, route, side, upkeep } from "./roads.ts";
import { type World, rand, cityRadius, dist, id as tileId, X, Y, layer } from "./world.ts";
import {
  regional,
  regionalTick,
  refreshFacilities,
  demandForCity,
  snapshot,
} from "./region.ts";
export function initial() {
  return {
    ops: operations(),
    cityTraffic: cityTraffic(),
    region: regional(),
    goal: 0,
    people: 0,
    fast: 0,
    delay: 0,
    moving: 0,
    unmet: {} as Record<number, number>,
    time: 0,
    cash: c.budget,
    week: 1,
    done: 0,
    miss: 0,
    weekly: 0,
    failed: 0,
    spent: 0,
    earned: 0,
    bad: 0,
    wins: 0,
    target: 10,
    seconds: 0,
    seq: 0,
    due: 0,
    localDue: 0,
    localCompleted: 0,
    served: [] as number[],
    crossings: [] as Crossing[],
    cars: [] as Car[],
  };
}
export type Car = {
  id: number;
  p: number[];
  k: number;
  x: number;
  s: number;
  v: number;
  l: number;
  wait: number;
  born: number;
  origin?: number;
  localCity?: number; // local trip, counted in city mobility rather than regional objectives
  delay?: number;
  rescue?: number;
  incidentDetour?: number;
  visual?: number;
  passing?: Pass;
  cooldown?: number;
  exitLane?: number;
  arc?: number;
  inner?: number;
  usedRamp?: boolean;
  usedZone?: boolean;
  facilityVisit?: boolean;
  visitSite?: number;
  tollUntil?: number;
  tollKey?: string;
  hardBrake?: number;
  driveFactor?: number;
};
export class Sim {
  urban = new Set<number>();
  urbanOwner: ReadonlyMap<number,number> = new Map();
  demandFactor=1;
  panels: [number, Edge][] = [];
  components = new Map<number, number>();
  intercity = new Set<number>();
  revLinks: [number, Edge][] = [];
  localNetworks = new Map<number, Net>();
  localNodes = new Map<number, number[]>();
  // Build small per-city route graphs only when a road changes, not each tick.
  refreshLocalNetworks() {
    this.localNetworks.clear();
    this.localNodes.clear();
    for (const city of this.w.cities) {
      const radius = cityRadius(city), net: Net = {};
      const local = (i: number) => i >= 0 && i < layer &&
        X(i) < this.w.n && Y(i) < this.w.n &&
        dist(city.i, i) <= radius && this.urban.has(i);
      for (let dy = -radius; dy <= radius; dy++)
        for (let dx = -radius; dx <= radius; dx++) {
          const x = X(city.i) + dx, y = Y(city.i) + dy;
          if (x < 0 || y < 0 || x >= this.w.n || y >= this.w.n) continue;
          const i = tileId(x, y);
          if (!local(i)) continue;
          const edges = this.net[i]?.filter(e => local(e.to) &&
            !isMotorway(e.type) && ![11,12,13,15].includes(e.type));
          if (edges?.length) net[i] = edges;
        }
      const nodes = Object.keys(net).map(Number).filter(i =>
        net[i].some(e => e.access && !e.barrier && e.lanes));
      if (nodes.length >= 3) {
        this.localNetworks.set(city.i, net);
        this.localNodes.set(city.i, nodes);
      }
    }
  }
  localPath(city: number, from: number, to: number, v: number, incoming = -1, ignoreClosures = false) {
    const net = this.localNetworks.get(city);
    if (!net || !net[from] || !net[to]) return [];
    const blocked=ignoreClosures?{}:this.blocked;
    if(!ignoreClosures&&v<6&&this.routingBlocked!==this.blocked){
      const alternate=route(net,from,to,v,this.load,incoming,this.routingBlocked,this.state.ops.weather,this.state.ops.stats);
      if(alternate.length)return alternate;
    }
    return route(net, from, to, v, this.load, incoming, blocked, this.state.ops.weather, this.state.ops.stats);
  }
  carPath(a: Car, from: number, to: number, incoming = -1) {
    return a.localCity === undefined ? this.path(from, to, a.v, incoming) :
      this.localPath(a.localCity, from, to, a.v, incoming);
  }
  equipment() {
    this.components = roadComponents(this.net);
    this.intercity = intercityCenters(this.w, this.components);
    this.refreshLocalNetworks();
    this.panels = [];
    this.revLinks = [];
    for (const k in this.net)
      for (const e of this.net[k]) {
        if (e.panel) this.panels.push([+k, e]);
        if (e.rev && +k < e.to) this.revLinks.push([+k, e]);
      }
  }
  blocked: Record<string, number> = {};
  incidentBlocked: Record<string, number> = {};
  routingBlocked: Record<string, number> = this.blocked;
  trafficIncidents: import("./operations.ts").Event[] = [];
  refreshBlocked() {
    this.incidentBlocked = activeClosures(this.state.ops.incidents, this.state.time, this.net);
    this.blocked = { ...this.incidentBlocked };
    for (const k in this.state.ops.manualClosures)
      if (this.state.ops.manualClosures[k]) this.blocked[k] = 99;
    this.routingBlocked=this.blocked;
    this.trafficIncidents=this.state.ops.incidents.filter(e=>e.kind!==2&&e.start<=this.state.time&&this.state.time<e.end);
    for(const ev of this.trafficIncidents)if(ev.detour){
      if(this.routingBlocked===this.blocked)this.routingBlocked={...this.blocked};
      this.routingBlocked[pair(ev.i,ev.j)]=99;
    }
  }
  setRoadClosures(links: [number,number][], closed: boolean) {
    const manual = this.state.ops.manualClosures, changed = new Set<string>();
    for (const [i,j] of links) {
      if (!this.net[i]?.some(e=>e.to===j) && !this.net[j]?.some(e=>e.to===i)) continue;
      const k = pair(i,j);
      if (!!manual[k] === closed) continue;
      if (closed) manual[k] = true;
      else delete manual[k];
      changed.add(k);
    }
    if (!changed.size) return;
    this.refreshBlocked();
    this.cache.clear();
    if (closed) {
      // Vehicles already on the closed segment may leave it, but never start
      // or enter it from another segment. Replan from the next safe junction.
      const occupied = new Map<string, number>();
      for (const a of this.state.cars)
        if(a.x<c.gap) {
          const key=[a.p[a.k],a.p[a.k+1],a.l].join("-");
          occupied.set(key,(occupied.get(key)??0)+1);
        }
      for (const a of this.state.cars) {
        if (a.arc !== undefined || a.passing) continue;
        const affected = a.p.slice(a.k,-1).some((i,k)=>changed.has(pair(i,a.p[a.k+k+1])));
        if (!affected) continue;
        const n = a.x>0 ? a.k+1 : a.k;
        if (n>=a.p.length-1) continue;
        const r = this.carPath(a, a.p[n], a.p.at(-1)!, a.p[n-1] ?? -1);
        if (r.length > 1) {
          if (a.x===0) {
            const e=this.net[r[0]].find(e=>e.to===r[1])!;
            const lanes=a.v===5?[-1]:Array.from({length:e.lanes},(_,l)=>l)
              .filter(l=>l>=(this.blocked[pair(r[0],r[1])]||0)&&laneOK(e,l,a.v,r.length>2?side(r[1],r[2]):-1));
            const lane=lanes.find(l=>!occupied.get([r[0],r[1],l].join("-")));
            if (lane===undefined) continue;
            const old=[a.p[a.k],a.p[a.k+1],a.l].join("-");
            occupied.set(old,Math.max(0,(occupied.get(old)??0)-1));
            const fresh=[r[0],r[1],lane].join("-");
            occupied.set(fresh,(occupied.get(fresh)??0)+1);
            a.s=0; a.l=lane; a.visual=a.l;
          }
          a.p=[...a.p.slice(0,n),...r];
        }
        // No route: keep the current destination and wait at the barrier.
      }
    }
    refreshFacilities(this);
  }
  divert(i:number,j:number,event?:import("./operations.ts").Event) {
    const affected=(p:number[],k=0)=>p.slice(k,-1).some((a,n)=>pair(a,p[k+n+1])===pair(i,j));
    this.cache.clear();
    const occupied=new Map<string,number>();
    for(const a of this.state.cars)if(a.x<c.gap){
      const k=[a.p[a.k],a.p[a.k+1],a.l].join("-");
      occupied.set(k,(occupied.get(k)??0)+1);
    }
    for(const a of this.state.cars){
      if(!affected(a.p,a.k)||a.v===5||a.rescue||a.arc!==undefined||a.passing)continue;
      const n=a.x>0?a.k+1:a.k;
      if(n>=a.p.length-1)continue;
      const r=this.carPath(a,a.p[n],a.p.at(-1)!,a.p[n-1]??-1);
      if(r.length<2||affected(r))continue;
      if(a.x===0 && r[1]!==a.p[a.k+1]){
        const e=this.net[r[0]]?.find(e=>e.to===r[1]);
        if(!e)continue;
        const lane=Array.from({length:e.lanes},(_,l)=>l).find(l=>l>=(this.blocked[pair(r[0],r[1])]??0)&&
          laneOK(e,l,a.v,r.length>2?side(r[1],r[2]):-1)&&!occupied.get([r[0],r[1],l].join("-")));
        if(lane===undefined)continue;
        const old=[a.p[a.k],a.p[a.k+1],a.l].join("-"),next=[r[0],r[1],lane].join("-");
        occupied.set(old,Math.max(0,(occupied.get(old)??0)-1));
        occupied.set(next,(occupied.get(next)??0)+1);
        a.s=0;a.l=lane;a.visual=lane;
      }
      a.p=[...a.p.slice(0,n),...r];
      if(event&&event.kind!==2) a.incidentDetour=event.id;
    }
  }
  cache = new Map<string, number[]>();
  load: Record<string, number> = {};
  signalLoad: Record<string, number> = {};
  density: Record<number, number[]> = {};
  maint = 0;
  constructor(
    public w: World,
    public net: Net,
    public free: boolean,
    public state = initial(),
  ) {
    this.state.cityTraffic ??= cityTraffic(this.state.time);
    this.state.localDue ??= 0;
    this.state.localCompleted ??= 0;
    this.urban = urbanTiles(w);
    this.urbanOwner = urbanOwners(w);
    this.equipment();
    this.maint = upkeep(net);
    this.state.ops = {
      ...operations(),
      ...this.state.ops,
      safety: { ...safetyLedger(), ...this.state.ops?.safety },
    };
    this.state.region = {
      ...regional(),
      ...this.state.region,
      development: { ...cityDevelopment(), ...this.state.region?.development },
    };
    this.demandFactor=populationDemand(this);
    for (const a of this.state.ops.incidents)
      if (a.start <= this.state.time) a.started = true;
    this.refreshBlocked();
    this.state.crossings ??= [];
    this.state.cars = this.state.cars.filter((a) => {
      if (a.v !== 5) return true;
      a.l = -1;
      return a.p
        .slice(a.k, -1)
        .every((i, m) =>
          net[i]?.some((e) => e.to === a.p[a.k + m + 1] && walkable(e)),
        );
    });
  }
  path(a: number, b: number, v: number, from = -1) {
    if (a === b) return [a];
    const component = this.components.get(a);
    if (component === undefined || component !== this.components.get(b))
      return [];
    let key = [a, b, v, from].join();
    if (!this.cache.has(key)) {
      if (this.cache.size >= c.cache) this.cache.clear();
      const preferred=v<6&&this.routingBlocked!==this.blocked?route(this.net,a,b,v,this.load,from,this.routingBlocked,this.state.ops.weather,this.state.ops.stats):[];
      this.cache.set(
        key,
        preferred.length ? preferred : route(
          this.net,
          a,
          b,
          v,
          this.load,
          from,
          this.blocked,
          this.state.ops.weather,
          this.state.ops.stats,
        ),
      );
    }
    return this.cache.get(key)!;
  }
  captureComparison() {
    const r = this.state.region;
    if (!r.baseline || r.comparison) {
      r.baseline = snapshot(this);
      r.comparison = null;
    } else r.comparison = snapshot(this);
  }
  miss(i?: number) {
    if (i !== undefined) this.state.unmet[i] = (this.state.unmet[i] || 0) + 1;
    this.state.miss++;
    this.state.failed++;
  }
  edit(net: Net, price: number, changed?: number[], construction = false) {
    let s = this.state;
    const works = constructionPlan(this.net, net, changed);
    if (
      s.done >= 10 &&
      price !== 0 &&
      (!s.region.baseline || s.region.comparison)
    ) {
      s.region.baseline = snapshot(this);
      s.region.comparison = null;
    }
    if (
      !this.free &&
      changed &&
      !s.ops.goals.alternative &&
      (!construction || !works.links.length) &&
      alternative(net, this.w, changed, this.blocked) &&
      !alternative(this.net, this.w, changed, this.blocked)
    )
      s.ops.goals.alternative = true;
    // Remove stale measurements of demolished physical links immediately.
    for (const k of Object.keys(s.ops.stats)) {
      const [i, j] = k.split("-").map(Number);
      if (!net[i]?.some((e) => e.to === j)) delete s.ops.stats[k];
    }
    this.net = net;
    for (const k of Object.keys(s.ops.manualClosures)) {
      const [i,j] = k.split("-").map(Number);
      if (!net[i]?.some(e=>e.to===j) && !net[j]?.some(e=>e.to===i)) delete s.ops.manualClosures[k];
    }
    if (works.affected.size) {
      // Replacing/demolishing/undoing a project must never leave ghost closures.
      const replacing = new Set([
        ...works.instant,
        ...works.links.map((e) => pair(e.i, e.j)),
      ]);
      s.ops.incidents = s.ops.incidents.filter(
        (e) =>
          e.project === undefined ||
          (net[e.i]?.some((a) => a.to === e.j) &&
            !(construction ? replacing : works.affected).has(pair(e.i, e.j))),
      );
      if (construction && works.links.length) {
        const events = constructionEvents(works, s.time, s.ops.incidentId);
        s.ops.incidentId += events.length;
        s.ops.incidents.push(...events);
      }
      this.refreshBlocked();
      this.cache.clear();
    }
    this.refreshBlocked();
    const touched = new Set(changed);
    s.crossings = s.crossings.filter(
      (q) =>
        !touched.has(q.i) &&
        !touched.has(q.j) &&
        net[q.i]?.some((e) => e.to === q.j),
    );
    if (!changed) this.cache.clear();
    else
      for (const [k, path] of this.cache)
        if (!path.length || path.some((i) => touched.has(i)))
          this.cache.delete(k);
    for (const i of touched)
      for (const e of net[i] ?? [])
        if (!e.rev) delete s.ops.directions[pair(i, e.to)];
    this.equipment();
    this.maint = upkeep(net);
    refreshFacilities(this);
    s.spent += price;
    if (!this.free) s.cash -= price;
    s.ops.dispatch = s.ops.dispatch.filter((a) =>
      a.p.every(
        (i, k) =>
          k === a.p.length - 1 || net[i]?.some((e) => e.to === a.p[k + 1]),
      ),
    );
    s.cars = s.cars.filter((a) => {
      if (changed && !a.p.some((i, k) => k >= a.k && touched.has(i)))
        return true;
      let i = a.p[a.k],
        j = a.p[a.k + 1],
        end = a.p.at(-1)!,
        edge = net[i]?.find(
          (e) =>
            e.to === j &&
            (a.v !== 5 || walkable(e)) &&
            e.lanes &&
            (a.rescue || e.mask & (1 << a.v)),
        );
      if (edge && a.x === 0 && (this.blocked[pair(i, j)] ?? 0) >= edge.lanes) {
        const bypass = this.carPath(a, i, end, a.p[a.k - 1] ?? -1);
        if (bypass.length > 1) {
          a.p = bypass;
          a.k = 0;
          a.x = a.s = 0;
          a.l = a.v === 5 ? -1 : 0;
          a.visual = a.l;
          a.arc = undefined;
          a.passing = undefined;
          return true;
        }
      }
      let p = edge ? this.carPath(a, j, end, i) : this.carPath(a, i, end);
      if (!p.length && Object.keys(this.blocked).length)
        p = a.localCity !== undefined ?
          this.localPath(a.localCity, edge ? j : i, end, a.v, edge ? i : -1, true) :
          route(
          net,
          edge ? j : i,
          end,
          a.v,
          this.load,
          edge ? i : -1,
          {},
          s.ops.weather,
          s.ops.stats,
        );
      if (!p.length || (!edge && p.length === 1)) {
        if (!a.rescue) {
          if (a.localCity === undefined) this.miss(a.origin);
          if (a.born >= s.cityTraffic.since)
            recordCityTraffic(
              s.cityTraffic,
              a.localCity ?? a.origin ?? a.p[0],
              a.v,
              "cancelled",
            );
        }
        return false;
      }
      if (edge) {
        a.p = [i, ...p];
        a.l = Math.min(
          a.l,
          edge.lanes -
            1 +
            Number(edge.rev && s.ops.directions[pair(i, j)]?.owner === i),
        );
      } else {
        a.p = p;
        a.x = a.s = a.l = 0;
      }
      if (a.v === 5) a.l = -1;
      else if (a.l < 0) a.l = 0;
      a.arc = undefined;
      a.passing = undefined;
      a.k = 0;
      return true;
    });
  }
  spawnLocal(index: Map<string, Car[]>, closed: Set<string>) {
    const s = this.state;
    if (s.cars.length >= c.maxCars) return;
    const active = new Map<number, number>();
    for (const a of s.cars)
      if (a.localCity !== undefined)
        active.set(a.localCity, (active.get(a.localCity) ?? 0) + 1);
    const pool = this.w.cities.filter(city => this.localNodes.has(city.i) &&
      (active.get(city.i) ?? 0) < Math.min(24, Math.max(3, Math.ceil(city.pop / 750))));
    if (!pool.length) return;
    const weight = (city: World["cities"][number]) => Math.sqrt(city.pop) /
      (1 + (active.get(city.i) ?? 0));
    const id = ++s.seq;
    let draw = rand(id * 193 + this.w.seed) * pool.reduce((sum, city) => sum + weight(city), 0);
    const city = pool.find(city => (draw -= weight(city)) <= 0) ?? pool[0];
    const nodes = this.localNodes.get(city.i)!;
    const r = rand(id * 137 + this.w.seed);
    const v = r < .57 ? 0 : r < .69 ? 1 : r < .88 ? 4 : 5;
    // Distinct neighbourhood endpoints, e.g. centre to residential streets or
    // two outer streets through a junction. Never circle a road just for traffic.
    for (let attempt = 0; attempt < 8; attempt++) {
      const from = nodes[Math.floor(rand(id * 71 + attempt * 19) * nodes.length)];
      const to = nodes[Math.floor(rand(id * 113 + attempt * 37) * nodes.length)];
      if (from === to || dist(from,to) < 2) continue;
      const p = this.localPath(city.i, from, to, v);
      if (p.length < 3 || new Set(p).size !== p.length) continue;
      if (this.launch(index, closed, id, p, v, false, undefined, city.i)) return;
    }
  }
  launch(index: Map<string, Car[]>, closed: Set<string>, id: number, p: number[], v: number,
    visit = false, visitSite?: number, localCity?: number) {
    const s = this.state, origin = localCity ?? p[0];
    let edge = this.net[p[0]].find((e) => e.to === p[1])!,
      l =
        v === 5
          ? -1
          : (Array.from({ length: edge.lanes }, (_, m) => m).find(
              (m) =>
                m >= (this.blocked[pair(p[0], p[1])] || 0) &&
                laneOK(edge, m, v, p.length > 2 ? side(p[1], p[2]) : -1),
            ) ?? -2);
    if (l === -2 || closed.has(pair(p[0], p[1]))) {
      if (localCity === undefined) {
        recordCityTraffic(s.cityTraffic, origin, v, "refused");
        this.miss(origin);
      }
      return false;
    }
    if (
      index
        .get(pair(p[0], p[1]))
        ?.some(
          (a) =>
            a.p[a.k] === p[0] &&
            a.p[a.k + 1] === p[1] &&
            a.l === l &&
            a.x <
              (c.lengths[a.v] + c.lengths[v]) / 2 +
                c.clearanceGap * c.weatherGap[s.ops.weather],
        )
    ) {
      if (localCity === undefined) {
        recordCityTraffic(s.cityTraffic, origin, v, "refused");
        this.miss(origin);
      }
      return false;
    }
    const laneOccupants = index.get(pair(p[0],p[1])) ?? [];
    if (localCity !== undefined && laneOccupants.filter(a =>
      a.p[a.k] === p[0] && a.p[a.k+1] === p[1] && a.l === l).length >= 3) return false;
    recordCityTraffic(s.cityTraffic, origin, v, "started");
    s.cars.push({
      id, origin: p[0], localCity, p, k: 0, x: 0, s: 0, v, l, wait: 0,
      born: s.time, facilityVisit: visit, visitSite,
    });
    const token = pair(p[0], p[1]);
    if (!index.has(token)) index.set(token, []);
    index.get(token)!.push(s.cars.at(-1)!);
    return true;
  }
  spawn(index: Map<string, Car[]>, closed: Set<string>, facility = false) {
    let s = this.state,
      cities = this.w.cities.filter((a) => this.intercity.has(a.i)),
      id = ++s.seq,
      r = rand(id + this.w.seed);
    if (s.cars.length >= c.maxCars) {
      this.miss();
      return;
    }
    if (this.w.cities.length < 2) return;
    let pool = r < 0.8 && cities.length >= 2 ? cities : this.w.cities;
    let weight = (b: World["cities"][number]) =>
      b.pop *
      demandForCity(b.type, s.time) *
      (s.region.event?.city === b.i ? 2.2 : 1);
    let total = pool.reduce((n, b) => n + weight(b), 0),
      draw = rand(id * 23) * total;
    let a = pool.find((b) => (draw -= weight(b)) <= 0) ?? pool[0],
      v =
        a.type === 2 || a.type === 4
          ? (id % 2) + 1
          : r < 0.5
            ? 0
            : 3 + (id % 3);
    let opts = pool.filter((x) => x !== a),
      preferred = opts.filter((x) =>
        v === 2
          ? x.type === 4 || x.type === 2
          : a.type === 0
            ? x.type === 1 || x.type === 3
            : x.type === 0,
      );
    if (preferred.length && rand(id * 103) < 0.7) opts = preferred;
    let b = opts[Math.floor(rand(id * 47) * opts.length)];
    let origin = a.i,
      destination = b.i,
      visit = false,
      visitSite: number | undefined;
    const rgn = s.region;
    const returning = rgn.returns.find((x) => x.ready <= s.time);
    if (facility && returning) {
      origin = returning.from;
      destination = returning.to;
      v = returning.v;
    } else if (facility) {
      const sites = rgn.facilities.filter((f) => f.connected);
      if (!sites.length) return;
      const day = c.week / 7;
      let draw =
        rand(id * 83) *
        sites.reduce((n, f) => n + siteWeight(f, s.time, day), 0);
      const f =
        sites.find((f) => (draw -= siteWeight(f, s.time, day)) <= 0) ??
        sites.at(-1)!;
      const trip = siteTrip(f, this.w, id, s.time, day);
      origin = trip.origin;
      destination = trip.destination;
      v = trip.v;
      if (
        trip.origin === f.i &&
        destination !== f.city &&
        !this.path(origin, destination, v).length
      )
        destination = f.city;
      visit = true;
      visitSite = f.i;
    } else if (rgn.event && a.i !== rgn.event.city && rand(id * 59) < 0.3) {
      destination = rgn.event.city;
    }
    let p = this.path(origin, destination, v);
    if (p.length < 2) {
      if (facility) {
        recordCityTraffic(s.cityTraffic, origin, v, "refused");
        return;
      }
      if (v === 5) {
        const cross = chooseCrossing(this.net, this.w, a.i, id, s.time);
        if (
          cross &&
          (this.blocked[pair(cross.i, cross.j)] ?? 0) < 99 &&
          !s.crossings.some((q) => q.i === cross.i && q.j === cross.j)
        ) {
          const occupied = index.get(pair(cross.i, cross.j))?.some((car) => {
            const u = car.p[car.k],
              b = car.p[car.k + 1];
            if (
              car.v === 5 ||
              !(
                (u === cross.i && b === cross.j) ||
                (u === cross.j && b === cross.i)
              )
            )
              return false;
            const delta = (u === cross.i ? cross.at : 1 - cross.at) - car.x;
            return delta > -0.24 && delta < 0.25;
          });
          if (!occupied || cross.raised) {
            s.crossings.push(cross);
            return;
          }
        }
      }
      recordCityTraffic(s.cityTraffic, origin, v, "refused");
      this.miss(origin);
      return;
    }
    if (!this.launch(index, closed, id, p, v, visit, visitSite)) return;
    if (facility && returning) {
      rgn.returns.splice(rgn.returns.indexOf(returning), 1);
    }
  }
  step(demand = 1, dt = c.step) {
    let s = this.state,
      t = (s.time += dt);
    tick(this);
    regionalTick(this, dt);
    if (Math.floor(t / 18) !== Math.floor((t - dt) / 18))
      this.signalLoad = { ...this.load };
    if (Math.floor(t) !== Math.floor(t - dt)) sample(this);
    const gapSize = c.gap * c.weatherGap[s.ops.weather],
      wet = c.weatherSpeed[s.ops.weather];
    const rings = new Map<number, number>(),
      evac = new Set<number>(),
      reversing = new Set<string>();
    if (Math.floor(t / 10) !== Math.floor((t - dt) / 10)) {
      // Clear old estimates even when only a previously unused route improved.
      this.cache.clear();
      // Bounded adaptive rerouting, only at segment boundaries; avoid reversing mid-link.
      let checked = 0;
      for (const a of s.cars) {
        if (checked >= 8) break;
        if (
          a.rescue ||
          a.passing ||
          a.arc !== undefined ||
          a.v >= 4 ||
          a.x > 0.15 ||
          a.k === 0 ||
          a.p.length - a.k < 5
        )
          continue;
        checked++;
        const i = a.p[a.k],
          j = a.p[a.k + 1],
          dest = a.p.at(-1)!;
        const p = this.carPath(a, j, dest, i);
        if (p.length > 1 && p[0] === j) a.p = [...a.p.slice(0, a.k + 1), ...p];
      }
      for (const [id, p] of this.cache)
        if (p.some((i, k) => (this.load[i + "-" + p[k + 1]] || 0) > 2))
          this.cache.delete(id);
    }
    let peak = Math.sin((t * Math.PI * 4) / (c.week / 7)) > 0.4;
    s.due +=
      dt * demand * (peak ? 2 : 0.65) * this.demandFactor;
    const connected = s.region.facilities.reduce(
      (n, f) => n + (f.connected ? siteWeight(f, t, c.week / 7) : 0),
      0,
    );
    s.region.facilityDue += dt * demand * Math.min(3, connected * 0.22);
    if (s.region.event) s.due += dt * demand * 0.8;
    // Independent, population-scaled local traffic persists even when no city
    // has an interurban connection. Keep a region-wide rate ceiling.
    s.localDue += dt * demand * Math.min(4.5, Math.min(3, this.localNodes.size * .18) * this.demandFactor) * (peak ? 1.25 : .85);
    if (s.due >= 1 || s.localDue >= 1 || s.region.facilityDue >= 1) {
      const index = new Map<string, Car[]>(),
        closed = new Set<string>();
      for (const a of s.cars) {
        const token = pair(a.p[a.k], a.p[a.k + 1]);
        if (!index.has(token)) index.set(token, []);
        index.get(token)!.push(a);
        if (a.passing?.lane === -2)
          for (const link of a.passing.links) closed.add(link);
      }
      while (s.due >= 1) {
        s.due--;
        this.spawn(index, closed);
      }
      while (s.localDue >= 1) {
        s.localDue--;
        this.spawnLocal(index, closed);
      }
      while (s.region.facilityDue >= 1) {
        s.region.facilityDue--;
        this.spawn(index, closed, true);
      }
    }
    s.crossings = s.crossings.filter((q) => t - q.start < duration);
    const stops = new Map<string, number>();
    for (const q of s.crossings)
      if (!q.raised) {
        stops.set(q.i + "-" + q.j, q.at);
        stops.set(q.j + "-" + q.i, 1 - q.at);
      }
    const ids = new Map<number, Car>(),
      reserved = new Set<string>(),
      opposing = new Set<string>();
    const reserve = (a: Car) => {
      const pass = a.passing!;
      for (const token of pass.links) reserved.add(token);
      if (pass.lane === -2)
        for (let k = a.k; k < pass.until; k++)
          opposing.add(a.p[k + 1] + "-" + a.p[k]);
    };
    let priority = new Map<number, number>();
    let lanes = new Map<string, Car[]>(),
      busy = new Set<number>(),
      load: Record<string, number> = {},
      density: Record<number, number[]> = {};
    let lane = (i: number, j: number, l: number) => {
      let key = i + "-" + j + "-" + l;
      if (!lanes.has(key)) lanes.set(key, []);
      return lanes.get(key)!;
    };
    for (let a of s.cars) {
      let i = a.p[a.k],
        j = a.p[a.k + 1],
        key = i + "-" + j;
      ids.set(a.id, a);
      if (a.passing) reserve(a);
      if (a.arc !== undefined) {
        const f = this.net[j]?.find((e) => e.to === a.p[a.k + 2]);
        if (f?.ring)
          rings.set(
            j,
            (rings.get(j) || 0) |
              ringReservation(f, side(j, i), side(j, a.p[a.k + 2])),
          );
      }
      if (a.rescue) evac.add(j);
      if (a.l === 1) reversing.add(pair(i, j));
      if (a.v === 5) {
        lane(i, j, -1).push(a);
        continue;
      }
      if (a.x > 0.75 && a.p[a.k + 2] !== undefined) {
        let out = this.net[j].find((e) => e.to === a.p[a.k + 2])!;
        const incoming = this.net[i].find((e) => e.to === j);
        const rule =
          (incoming?.approach ?? -1) >= 0 ? incoming!.approach : out.rule;
        if (greenLight(this.net, i, j, out, t, this.signalLoad, incoming))
          priority.set(
            j,
            Math.min(
              priority.get(j) ?? 3,
              out.type === 14 ? 0 : priorityRank(rule),
            ),
          );
      }
      lane(i, j, a.l).push(a);
      load[key] = (load[key] || 0) + 1;
      let q = (density[i] ??= [0, 0, 0]);
      q[0]++;
      q[1] += a.s;
      if (a.s < 4) q[2]++;
      if (this.net[i].length > 2 && a.x > 0 && a.x < c.gap) busy.add(i);
    }
    for (const [i, e] of this.revLinks)
      reversible(s.ops, i, e, t, reversing.has(pair(i, e.to)));
    this.load = load;
    this.density = density;
    for (let row of lanes.values())
      if (row.length > 1) row.sort((a, b) => a.x - b.x);
    // Change lanes against the ordered occupancy snapshot before movement.
    for (const a of s.cars) {
      if (a.v === 5 || a.arc !== undefined) continue;
      const { p, k } = a,
        i = p[k],
        j = p[k + 1];
      const e = this.net[i].find((f) => f.to === j)!;
      if (
        !e.climb &&
        !a.l &&
        !a.visual &&
        !s.ops.incidents.length &&
        load[i + "-" + j] === 1
      )
        continue;
      const row = lane(i, j, a.l);
      const leader = row.find((b) => b.x > a.x),
        blocked = this.blocked[pair(i, j)] || 0;
      const available = (l: number) =>
        lane(i, j, l).every(
          (b) => Math.abs(a.x - b.x) > spacing(a, b, s.ops.weather),
        );
      let target = a.l;
      if (e.climb && !a.rescue) {
        const preferredLane = slowLaneVehicle(a.v) ? 1 : 0;
        if (
          preferredLane !== a.l &&
          blocked <= preferredLane &&
          laneOK(e, preferredLane, a.v) &&
          available(preferredLane)
        ) {
          target = preferredLane;
          a.passing = undefined;
        }
      } else if (a.passing) {
        const other = ids.get(a.passing.leader);
        const ahead = other
          ? p.slice(k, a.passing.until + 1).indexOf(other.p[other.k])
          : -1;
        const cleared =
          !other ||
          a.x - ahead - other.x >= spacing(a, other, s.ops.weather) + 0.025;
        if (
          available(0) &&
          (cleared || (k + 1 >= a.passing.until && a.x > 0.84) || blocked)
        ) {
          target = 0;
          a.passing = undefined;
          a.cooldown = t + 1.5;
        }
      } else if (a.l === -2 && available(0)) target = 0;
      else if (
        blocked > a.l &&
        blocked < e.lanes &&
        available(blocked) &&
        laneOK(e, blocked, a.v)
      )
        target = blocked;
      else if (
        e.passing &&
        a.l === 0 &&
        leader &&
        leader.x - a.x < gapSize * 3.4 &&
        (a.cooldown ?? 0) < t
      ) {
        const pass = consider(
          a,
          leader,
          this.net,
          load,
          reserved,
          this.blocked,
          stops,
          s.ops.weather,
          lane,
        );
        if (pass) {
          a.passing = pass;
          target = pass.lane;
          reserve(a);
        }
      } else if (
        a.l === 1 &&
        !e.rev &&
        available(0) &&
        laneOK(e, 0, a.v) &&
        !blocked &&
        a.x > 0.65 &&
        p[k + 2] !== undefined &&
        this.net[j].some((f) => f.to === p[k + 2] && f.type === 15)
      )
        target = 0;
      if (target !== a.l) {
        row.splice(row.indexOf(a), 1);
        a.visual ??= a.l;
        a.l = target;
        const dest = lane(i, j, target);
        dest.push(a);
        dest.sort((x, y) => x.x - y.x);
      }
      a.visual =
        (a.visual ?? a.l) +
        Math.max(
          -dt * c.changeRate,
          Math.min(dt * c.changeRate, a.l - (a.visual ?? a.l)),
        );
    }
    let end = new Set<number>(),
      moved = new Set<number>();
    for (let row of lanes.values())
      for (let z = row.length - 1; z >= 0; z--) {
        let a = row[z];
        if (moved.has(a.id)) continue;
        let { p, k, v } = a,
          i = p[k],
          j = p[k + 1],
          h = p[k + 2],
          e = this.net[i].find((b) => b.to === j)!,
          f = this.net[j]?.find((b) => b.to === h),
          angle = f ? turnAngle(this.net,i,j,h) : 0;
        const sectors = f?.ring
            ? ringReservation(f, side(j, i), side(j, h))
            : 0,
          conflict = !!((rings.get(j) || 0) & sectors);
        const token = pair(i,j), manual = !!s.ops.manualClosures[token];
        if (manual && a.x === 0) {
          a.s = 0; a.wait += dt; a.delay = (a.delay || 0) + dt;
          s.delay += dt; s.moving += dt;
          continue;
        }
        const obstruction = manual ? this.incidentBlocked[token] || 0 : this.blocked[token] || 0;
        const leaving = isMotorway(e.type) && f?.type === 15;
        let top =
            Math.min(
              preferred(a, e, s.ops.weather, load[i + "-" + j] || 0),
              leaving ? f.speed + (1 - a.x) * 50 : Infinity,
            ) *
            wet *
            (obstruction ? 0.55 : 1) *
            (evac.has(j) && !a.rescue ? 0.65 : 1) *
            (v===5?1:wearSpeedFactor(s.ops.stats[i + "-" + j]?.wear || 0)),
          cap = top,
          l = 0,
          space = row[z + 1]
            ? row[z + 1].x - a.x - spacing(a, row[z + 1], s.ops.weather)
            : 2;
        const arcNode = a.x < 0.5 ? i : j,
          arcFrom = a.x < 0.5 ? p[k - 1] : i,
          arcTo = a.x < 0.5 ? j : h;
        let travel = 1;
        if (
          arcFrom !== undefined &&
          arcTo !== undefined &&
          v !== 5 &&
          turnAngle(this.net,arcFrom,arcNode,arcTo) !== 0
        ) {
          const curve = bend(arcFrom, arcNode, arcTo, this.net);
          travel = curve.length(
            section(this.net, i, j).offset(a.visual ?? a.l),
          );
          top = Math.min(top, physical(e, v, curve.angle) * wet);
          if (row[z + 1])
            space = Math.min(
              space,
              row[z + 1].x -
                a.x -
                spacing(a, row[z + 1], s.ops.weather) / travel,
            );
        }
        if (v !== 5 && a.l < obstruction && obstruction && a.x <= 0.68)
          space = Math.min(space, 0.68 - a.x);
        if (
          a.l === -2 &&
          (a.passing?.until ?? 0) <= k + 1 &&
          a.x > 0.58 &&
          lane(i, j, 0).some((b) => Math.abs(a.x - b.x) < gapSize)
        )
          space = Math.min(space, 0.98 - a.x);
        if (v === 5) {
          l = -1;
          if (
            f &&
            ((this.blocked[pair(j, h)] ?? 0) >= 99 ||
              (lane(j, h, -1)[0]?.x ?? 2) < c.gap)
          ) {
            space = Math.min(space, 1 - a.x);
            cap = 0;
          }
        } else if (f) {
          const explicit = (e.approach ?? -1) >= 0;
          const rule = explicit ? e.approach : f.rule;
          const rank = priorityRank(rule);
          cap = Math.min(
            Math.min(angle ? physical(f, v, angle) : Infinity, preferred(a, f)),
            this.net[j].length > 2 &&
              e.type !== 15 &&
              !leaving &&
              !isMotorway(e.type)
              ? 45
              : 150,
          );
          let best = -1;
          const aux =
            (f.aux === 1 && e.type === 15) ||
            (f.aux === -1 &&
              this.net[h].some((g) => g.to === p[k + 3] && g.type === 15));
          const extra =
            aux ||
            (f.rev && reversible(s.ops, j, f, t, reversing.has(pair(j, h))));
          for (
            let m = this.blocked[pair(j, h)] || 0;
            m < f.lanes + Number(extra);
            m++
          ) {
            if (
              !laneOK(f, m, v, p[k + 3] === undefined ? -1 : side(h, p[k + 3]))
            )
              continue;
            if (
              f.turn &&
              f.lanes > 1 &&
              p[k + 3] !== undefined &&
              f.exclusive < 0
            ) {
              let turns = turnAngle(this.net,j,h,p[k+3]) !== 0;
              if ((m === f.lanes - 1) !== turns) continue;
            }

            const front = lane(j, h, m)[0];
            let gap = front
              ? front.x - spacing(a, front, s.ops.weather) + gapSize
              : 2;
            if (m === a.l && front)
              space = Math.min(
                space,
                1 - a.x + front.x - spacing(a, front, s.ops.weather),
              );
            if (f.ring && gap < 0.45 + gapSize) continue;
            if (aux && m === 2 && gap >= gapSize) gap += 4;
            if (!aux && m === a.l && gap >= gapSize) gap += 3;
            if (m === 1 && reserved.has(pair(j, h)) && a.l !== 1 && !a.passing)
              continue;
            if (
              isMotorway(f.type) &&
              m === 0 &&
              this.net[h].some((b) => b.type === 15 && b.to === p[k + 3]) &&
              gap >= gapSize
            )
              gap += 2;
            if (gap > best) {
              best = gap;
              l = m;
            }
          }
          if (a.passing && a.passing.until > k + 1) {
            l = a.passing.lane;
            best = lane(j, h, l)[0]?.x ?? 2;
          }

          if (
            s.ops.manualClosures[pair(j,h)] ||
            opposing.has(j + "-" + h) ||
            ((explicit || a.wait < 2) && (priority.get(j) ?? 3) < rank) ||
            (evac.has(j) && !a.rescue && !a.arc && a.wait < 1) ||
            best < gapSize ||
            (load[h + "-" + j] && lane(h, j, -2).length > 0) ||
            (f.ring && conflict && a.arc === undefined) ||
            busy.has(j) ||
            !greenLight(this.net, i, j, f, t, this.signalLoad, e) ||
            (rule === 1 && a.wait < 0.7) ||
            (!explicit && rule === 2 && a.wait < 0.25)
          ) {
            cap = 0;
            space = Math.min(space, 1 - a.x);
          }
        }
        if (f?.ring && v !== 5) {
          top = Math.min(top, 30);
          if (a.x >= 0.5 && a.arc === undefined && cap > 0 && !conflict) {
            a.arc = 0;
            a.exitLane = l;
            a.inner = ringLane(side(j, i), side(j, h), f.ring);
            rings.set(j, (rings.get(j) || 0) | sectors);
          }
          if (a.arc !== undefined) {
            const sweep = (side(j, i) - side(j, h) + 6) % 6 || 6;
            a.arc = Math.min(
              1,
              a.arc + (dt * 6 * wet) / (sweep * c.ringSeconds * f.diameter),
            );
            if (a.arc < 1) {
              a.x = 0.5;
              a.s = Math.min(24 * wet, top);
              continue;
            }
            if (!cap) {
              a.s = 0;
              continue;
            }
            a.x = 1;
          } else space = Math.min(space, 0.5 - a.x);
        }
        const stop = stops.get(i + "-" + j);
        if (v !== 5 && stop !== undefined && a.x < stop)
          space = Math.min(space, stop - a.x - 0.24);
        const curveDistance = Math.max(0, (angle && cap > 0 ? 0.5 : 1) - a.x);
        const decel = Math.sqrt(
          cap * cap + 2 * c.braking[v] * curveDistance * ((3600 * c.km) / 6),
        );
        let desired = Math.min(top, decel);
        if (row[z + 1])
          desired = Math.min(
            desired,
            Math.sqrt(
              row[z + 1].s ** 2 + 2 * c.braking[v] * Math.max(0, space) * 60,
            ),
          );
        if (e.radar && v < 4)
          desired = Math.min(
            desired,
            posted(e, a.l, s.ops.weather, load[i + "-" + j] || 0) * 0.97,
          );
        const beforeSpeed = a.s;
        a.s += Math.max(
          -c.braking[v] * dt,
          Math.min(c.acceleration[v] * dt, desired - a.s),
        );
        a.s = Math.min(top, a.s);
        if (v < 4 && beforeSpeed - a.s > c.braking[v] * dt * 0.8)
          a.hardBrake = Math.min(1.5, (a.hardBrake ?? 0) + 0.15);
        let move = Math.min(
          (a.s * dt * 6) / (3600 * c.km * travel),
          Math.max(0, space),
        );
        s.moving += dt;
        if (move < 0.0001) {
          a.delay = (a.delay || 0) + dt;
          s.delay += dt;
          a.s = 0;
          a.wait += dt;
        } else a.wait = 0;
        a.x += move;
        // A stopped car can reach the very end of a link due to deceleration;
        // do not let the usual transition cross a manual barrier at that point.
        if (f && s.ops.manualClosures[pair(j,h)] && a.x >= 1 - 1e-7) {
          a.x = .999; a.s = 0;
          continue;
        }
        if (a.x >= 1 - 1e-7) {
          if ((e.toll ?? 0) > 0 && v < 4 && !a.rescue) {
            const key = i + "-" + j + "-" + a.k;
            if (a.tollKey !== key) {
              a.tollKey = key;
              a.tollUntil = t + 1.6;
              a.x = 1;
              a.s = 0;
              continue;
            }
            if ((a.tollUntil ?? 0) > t) {
              a.x = 1;
              a.s = 0;
              continue;
            }
          }
          if (f && cap === 0) {
            a.x = 1;
            continue;
          }
          if ((e.toll ?? 0) > 0 && v < 4 && !a.rescue) {
            const fee = e.toll ?? 0;
            s.region.tollIncome += fee;
            s.region.tollTrips++;
            if (!this.free) {
              s.cash += fee;
              s.earned += fee;
            }
          }
          if (v !== 5) record(s.ops, a, t, e, this.trafficIncidents);
          if (e.type === 15) a.usedRamp = true;
          if (e.zone !== 63) a.usedZone = true;
          if (f) {
            if (v !== 5 && this.net[j].length > 2) busy.add(j);
            a.visual ??= a.l;
            a.k++;
            a.x = a.arc === undefined ? a.x - 1 : 0.5;
            a.arc = undefined;
            a.inner = undefined;
            a.l = l;
            moved.add(a.id);
            lane(j, h, l).unshift(a);
            row.splice(z, 1);
          } else {
            end.add(a.id);
            if (a.rescue) {
              respond(this, a.rescue, v);
              continue;
            }
            if (a.localCity !== undefined) {
              s.localCompleted++;
              if (a.born >= s.cityTraffic.since) {
                recordCityTraffic(s.cityTraffic, a.localCity, v, "finished");
                recordCityTraffic(s.cityTraffic, a.localCity, v, "arrived");
              }
              // Local activity influences real traffic/safety but cannot be used
              // to farm intercity objectives, fares, or population bonuses.
              continue;
            }
            if (a.usedRamp) s.ops.servedRamp++;
            if (a.usedZone) s.ops.servedZone++;
            const facility = s.region.facilities.find(
              (f) => f.i === (a.visitSite ?? j),
            );
            if (facility && a.facilityVisit) {
              facility.visits++;
              s.region.servedFacilities++;
              if (facility.kind === 2) s.region.deliveries++;
              s.region.returns.push({
                from: j,
                to: a.origin ?? p[0],
                v,
                ready: t + (facility.kind === 1 || facility.kind >= 3 ? 10 : 4),
              });
            }
            const flow = (a.origin ?? p[0]) + "-" + j;
            s.region.flows[flow] = (s.region.flows[flow] ?? 0) + 1;
            if (a.born >= s.cityTraffic.since) {
              recordCityTraffic(s.cityTraffic, a.origin ?? p[0], v, "finished");
              recordCityTraffic(s.cityTraffic, j, v, "arrived");
            }
            recordRegionalTrip(
              this,
              a.origin ?? p[0],
              j,
              v,
              a.born,
              a.delay ?? 0,
              a.p,
            );
            s.region.completedDelay += a.delay ?? 0;
            s.done++;
            s.weekly++;
            if ((a.delay || 0) < 3) s.fast++;
            s.seconds += t - a.born;
            for (let city of [a.origin ?? p[0], j])
              if (
                this.w.cities.some((b) => b.i === city) &&
                !s.served.includes(city)
              ) {
                s.served.push(city);
                s.people += this.w.cities.find((b) => b.i === city)?.pop ?? 0;
              }
            if (!this.free) {
              s.cash += c.fare;
              s.earned += c.fare;
            }
          }
        }
      }
    if (end.size) s.cars = s.cars.filter((a) => !end.has(a.id));
    bonus(this);
    if (s.time>=s.week*c.week) this.demandFactor=applyCityGrowth(this);
    settle(s, this.w, this.free, this.maint);
  }
}
