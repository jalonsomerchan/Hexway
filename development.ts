import { dist, rand, layer, type World } from "./world.ts";
import type { Facility } from "./region.ts";
import type { Sim } from "./sim.ts";
import { cfg as c } from "./config.ts";

export const developmentKinds = {
  neighborhood: 3,
  industry: 4,
  hospital: 5,
} as const;
export const freight = (kind: number) =>
  kind === 2 || kind === developmentKinds.industry;
export const urbanSite = (kind: number) =>
  kind >= developmentKinds.neighborhood;
export type GrowthWeek = { completed:number; delay:number; partners:Record<number,number> };
export type GrowthReport = { added:number; completed:number; reliability:number; delay:number; reason:"isolated"|"low-demand"|"congested"|"growing"|"limit" };
export type BypassMission = { city:number; from:number; to:number; mode:number; created:number; before:Sample; after:Sample; avoided:number; won:boolean };
export type Sample = { n: number; seconds: number; delay: number };
export type TrafficMission = {
  from: number;
  to: number;
  created: number;
  before: Sample;
  after: Sample;
  won: boolean;
};
export const projectRewards = {
  hospital: 700,
  connection: 900,
  congestion: 800,
  travel: 800,
} as const;
export type Project = keyof typeof projectRewards;
const blank = (): Sample => ({ n: 0, seconds: 0, delay: 0 });
const add = (s: Sample, seconds: number, delay: number) => {
  s.n++;
  s.seconds += seconds;
  s.delay += delay;
};
export const average = (s: Sample, field: "delay" | "seconds") =>
  s.n ? s[field] / s.n : 0;
export const cityDevelopment = () => ({
  basePopulation: {} as Record<number, number>,
  growthWeek: {} as Record<number, GrowthWeek>,
  growthReport: {} as Record<number, GrowthReport>,
  nextIndustryTry: c.industryFirst,
  bypassCandidates: {} as Record<string, Sample>,
  bypass: null as BypassMission | null,
  bypassRewards: [] as number[],
  lastExpansion: 0,
  nextHospitalTry: 30,
  hospital: -1,
  won: [] as Project[],
  grants: 0,
  routeSamples: {} as Record<string, Sample>,
  congestionSamples: {} as Record<string, Sample>,
  travel: null as TrafficMission | null,
  congestion: null as TrafficMission | null,
});
export type Development = ReturnType<typeof cityDevelopment>;

// Additional districts locate on a real undeveloped tile and remain part of
// their parent city even if another city is closer by road.
export function develop(
  sim: Sim,
  create: (kind: number, city: number) => Facility | null,
) {
  const { state: s, w } = sim,
    d = s.region.development;
  if (!Object.keys(d.basePopulation).length)
    for (const city of w.cities) d.basePopulation[city.i] = city.pop;
  if (d.hospital < 0 && s.time >= d.nextHospitalTry) {
    d.nextHospitalTry = s.time + 5;
    const city = w.cities.find((c) => sim.net[c.i]?.length) ?? w.cities[0];
    if (city) {
      const f = create(developmentKinds.hospital, city.i);
      if (f) d.hospital = f.i;
    }
  }
  // Independent industrial opportunities appear even in a region which has
  // not yet grown: the player can choose when they are worth connecting.
  if (s.time >= d.nextIndustryTry) {
    d.nextIndustryTry = s.time + c.industryInterval;
    const industries = s.region.facilities.filter(f=>f.kind===developmentKinds.industry);
    const candidates = w.cities.filter(city=>!industries.some(f=>f.city===city.i))
      .sort((a,b)=>Number(sim.intercity.has(b.i))-Number(sim.intercity.has(a.i)) || b.pop-a.pop || a.i-b.i);
    if (industries.length < Math.min(c.industryLimit,Math.max(1,Math.ceil(w.cities.length/2)))) {
      for (const city of candidates.slice(0,6))
        if (create(developmentKinds.industry,city.i)) break;
    }
  }
  if (s.time - d.lastExpansion < 12) return;
  const districts = s.region.facilities.filter(
    (f) =>
      f.kind === developmentKinds.neighborhood ||
      f.kind === developmentKinds.industry,
  );
  // Cap the number of new destinations independently of fuel/rest facilities.
  if (districts.length >= Math.min(20, w.cities.length)) {
    d.lastExpansion = s.time;
    return;
  }
  for (const city of w.cities) {
    d.basePopulation[city.i] ??= city.pop;
    const neighborhood=districts.some(f=>f.city===city.i && f.kind===developmentKinds.neighborhood);
    const industry=districts.some(f=>f.city===city.i && f.kind===developmentKinds.industry);
    if(neighborhood&&industry) continue;
    const type=neighborhood?developmentKinds.industry:developmentKinds.neighborhood;
    if(city.pop<Math.ceil(d.basePopulation[city.i]*(neighborhood?1.095:1.045))) continue;
    if(type===developmentKinds.industry && districts.filter(f=>f.kind===type).length >=
      Math.min(c.industryLimit,Math.max(1,Math.ceil(w.cities.length/2)))) continue;
    if (create(type, city.i)) {
      d.lastExpansion = s.time;
      break;
    }
  }
  d.lastExpansion = s.time;
}

export function siteWeight(f: Facility, time: number, day: number) {
  const hour = ((time / day) * 24) % 24;
  const peak = (center: number, width: number) =>
    Math.max(0, 1 - Math.abs(hour - center) / width);
  if (f.kind === developmentKinds.neighborhood)
    return 1.3 + Math.max(peak(8, 3), peak(18, 3)) * 1.2;
  if (f.kind === developmentKinds.industry)
    return 1.45 + 1.5 * Math.max(peak(7, 4), peak(15, 4));
  if (freight(f.kind))
    return 0.8 + Math.max(peak(7, 4), peak(15, 4));
  if (f.kind === developmentKinds.hospital) return 0.65 + peak(11, 6);
  return 1;
}

// Residential trips start in the district, industrial trips carry freight,
// and hospitals attract cars. Return legs are generated by the normal visitor
// system, rather than a synthetic increase in traffic figures.
export function siteTrip(
  f: Facility,
  w: World,
  id: number,
  time: number,
  day: number,
) {
  const residential = f.kind === developmentKinds.neighborhood;
  const v = freight(f.kind)
    ? 2
    : f.kind === developmentKinds.hospital
      ? 0
      : rand(id * 93) < 0.2
        ? 1
        : 0;
  let city = f.city;
  if (
    residential &&
    ((time / day) * 24) % 24 >= 7 &&
    ((time / day) * 24) % 24 < 17 &&
    rand(id * 107) < 0.3
  ) {
    // Commuters generally go to their city, but some travel to nearby towns.
    const options = w.cities.filter(
      (c) =>
        c.i !== f.city &&
        dist(c.i, f.city) < 35 &&
        [1, 2, 3, 4].includes(c.type),
    );
    if (options.length)
      city = options[Math.floor(rand(id * 119) * options.length)].i;
  }
  return {
    origin: residential ? f.i : city,
    destination: residential ? city : f.i,
    v,
  };
}

function pay(sim: Sim, project: Project) {
  const d = sim.state.region.development;
  if (d.won.includes(project)) return;
  d.won.push(project);
  if (!sim.free) {
    const reward = projectRewards[project];
    sim.state.cash += reward;
    sim.state.earned += reward;
    d.grants += reward;
  }
}
export function checkConnectionMissions(sim: Sim) {
  const r = sim.state.region,
    d = r.development;
  const hospital = r.facilities.find((f) => f.i === d.hospital);
  if (hospital?.connected && hospital.visits >= 6) pay(sim, "hospital");
  const served = r.facilities.filter(
    (f) => f.kind !== developmentKinds.hospital && f.connected && f.visits >= 3,
  ).length;
  if (served >= 3) pay(sim, "connection");
}

const maxRoutes = 160;
function routeSample(samples: Record<string, Sample>, key: string) {
  if (!(key in samples) && Object.keys(samples).length >= maxRoutes) {
    const least = Object.keys(samples).reduce((a, b) =>
      samples[a].n <= samples[b].n ? a : b,
    );
    delete samples[least];
  }
  return (samples[key] ??= blank());
}

// All baselines and subsequent results use completed real trips, identical
// origin/destination and equally sized non-overlapping samples. Trucks and commuter
// services cannot create funding by changing the measurement scope.
export function populationDemand(sim:Sim) {
  const d=sim.state.region.development;
  let actual=0, baseline=0;
  for(const city of sim.w.cities) {
    d.basePopulation[city.i] ??= city.pop;
    actual+=city.pop; baseline+=d.basePopulation[city.i];
  }
  return Math.max(1,Math.min(c.growthPopulationLimit,actual/Math.max(1,baseline)));
}
function reciprocal(sim:Sim, a:number,b:number) {
  return sim.path(a,b,0).length>1 && sim.path(b,a,0).length>1;
}
export function applyCityGrowth(sim:Sim) {
  const s=sim.state,d=s.region.development;
  for(const city of sim.w.cities) {
    const row=d.growthWeek[city.i] ?? {completed:0,delay:0,partners:{}},
      completed=row.completed,
      delay=completed?row.delay/completed:0,
      reliability=completed/Math.max(1,completed+(s.unmet[city.i]??0)),
      limit=Math.max(city.pop,Math.round((d.basePopulation[city.i]??city.pop)*c.growthPopulationLimit));
    const partners=Object.keys(row.partners).map(Number).sort((a,b)=>row.partners[b]-row.partners[a]).slice(0,6);
    const linked=partners.some(other=>reciprocal(sim,city.i,other));
    let reason:GrowthReport["reason"]="low-demand",added=0;
    if(!sim.intercity.has(city.i) || (completed>=c.growthMinimumTrips && !linked)) reason="isolated";
    else if(completed<c.growthMinimumTrips) reason="low-demand";
    else if(reliability<c.growthMinimumReliability || delay>c.growthMaxDelay) reason="congested";
    else if(city.pop>=limit) reason="limit";
    else {
      reason="growing";
      const quality=Math.max(0,Math.min(1,1-delay/c.growthMaxDelay));
      added=Math.min(limit-city.pop,Math.max(1,Math.round(city.pop*c.growth*(0.6+0.4*quality))));
      city.pop+=added;
    }
    d.growthReport[city.i]={added,completed,reliability,delay,reason};
  }
  d.growthWeek={};
  return populationDemand(sim);
}
function recordGrowth(sim:Sim,from:number,to:number,v:number,delay:number){
  if(v>=4) return;
  const rows=sim.state.region.development.growthWeek;
  for(const [city,other] of [[from,to],[to,from]]) {
    const row=rows[city]??={completed:0,delay:0,partners:{}};
    row.completed++;
    row.delay+=delay;
    row.partners[other]=(row.partners[other]??0)+1;
  }
}
function recordBypass(sim:Sim,from:number,to:number,v:number,born:number,delay:number,path:number[]){
  if((v!==0 && v!==2)||path[0]!==from||path.at(-1)!==to) return;
  const d=sim.state.region.development,time=sim.state.time,seconds=time-born;
  const passed=new Set<number>();
  for(const tile of path) {
    const city=sim.urbanOwner.get(tile%layer);
    if(city!==undefined && city!==from && city!==to) passed.add(city);
  }
  let m=d.bypass;
  if(m && !m.won) {
    if(m.from!==from||m.to!==to||m.mode!==v||born<m.created) return;
    add(m.after,seconds,delay);
    if(!passed.has(m.city)) m.avoided++;
    if(m.after.n>=c.bypassSamples) {
      // Preserve legal access to the city itself. Closing/demolishing it is
      // not a successful bypass, even if cars can now avoid the urban area.
      if(m.avoided/m.after.n>=c.bypassAvoided &&
        average(m.after,"seconds")<=average(m.before,"seconds")*c.bypassMaxTimeRatio &&
        (reciprocal(sim,m.city,m.from)||reciprocal(sim,m.city,m.to))) {
        m.won=true;
        if(!d.bypassRewards.includes(m.city)) {
          d.bypassRewards.push(m.city);
          if(!sim.free){sim.state.cash+=c.bypassReward;sim.state.earned+=c.bypassReward;d.grants+=c.bypassReward;}
        }
      } else {m.after=blank();m.avoided=0;}
    }
    return;
  }
  for(const city of passed){
    if(d.bypassRewards.includes(city)) continue;
    const sample=routeSample(d.bypassCandidates,[city,from,to,v].join("-"));
    add(sample,seconds,delay);
    if(sample.n>=c.bypassSamples) {
      d.bypass={city,from,to,mode:v,created:time,before:{...sample},after:blank(),avoided:0,won:false};
      d.bypassCandidates={};
      return;
    }
  }
}
export function recordRegionalTrip(
  sim: Sim,
  from: number,
  to: number,
  v: number,
  born: number,
  delay: number,
  path?: number[],
) {
  if (
    !sim.w.cities.some((c) => c.i === from) ||
    !sim.w.cities.some((c) => c.i === to) ||
    from === to
  )
    return;
  recordGrowth(sim,from,to,v,delay);
  if(path) recordBypass(sim,from,to,v,born,delay,path);
  if(v!==0) return;
  const d = sim.state.region.development,
    time = sim.state.time,
    seconds = time - born;
  const sampleSize = 12;
  const key = from + "-" + to;
  if (!d.travel) {
    const a = routeSample(d.routeSamples, key);
    add(a, seconds, delay);
    if (a.n >= sampleSize) {
      if (average(a, "seconds") >= 8) {
        d.travel = {
          from,
          to,
          created: time,
          before: { ...a },
          after: blank(),
          won: false,
        };
        d.routeSamples = {};
      } else d.routeSamples[key] = blank();
    }
  } else if (
    !d.travel.won &&
    from === d.travel.from &&
    to === d.travel.to &&
    born >= d.travel.created
  ) {
    const m = d.travel;
    add(m.after, seconds, delay);
    if (m.after.n >= sampleSize) {
      if (average(m.after, "seconds") <= average(m.before, "seconds") * 0.9) {
        m.won = true;
        pay(sim, "travel");
      } else m.after = blank();
    }
  }
  if (!d.congestion) {
    const a = routeSample(d.congestionSamples, key);
    add(a, seconds, delay);
    if (a.n >= sampleSize) {
      if (average(a, "delay") >= 2) {
        d.congestion = {
          from,
          to,
          created: time,
          before: { ...a },
          after: blank(),
          won: false,
        };
        d.congestionSamples = {};
      } else d.congestionSamples[key] = blank();
    }
  } else if (
    !d.congestion.won &&
    from === d.congestion.from &&
    to === d.congestion.to &&
    born >= d.congestion.created
  ) {
    const m = d.congestion;
    add(m.after, seconds, delay);
    if (m.after.n >= sampleSize) {
      if (
        average(m.after, "delay") <= average(m.before, "delay") * 0.8 &&
        average(m.after, "seconds") <= average(m.before, "seconds") * 1.1
      ) {
        m.won = true;
        pay(sim, "congestion");
      } else m.after = blank();
    }
  }
}
