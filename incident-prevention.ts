import { riskFactor, physical, posted, junctionVisibility, observations } from "./safety.ts";
import { recentVolume, directionalTraffic } from "./road-classes.ts";
import type { World } from "./world.ts";
import type { Edge,Net } from "./roads.ts";
import type { Metric,Ops } from "./operations.ts";
import { urbanTiles } from "./urban-zones.ts";
export function forecastRoadRisk(w:World,net:Net,i:number,e:Edge,m:Metric|undefined,weather:number,urban:boolean) {
  if(!e.lanes||!(e.mask&15))return 0;
  const capacity=m?.lanes.reduce((sum,n)=>sum+n,0)??0;
  const legal=posted(e,0,weather,capacity),max=physical(e,0);
  const observed=m&&observations(m);
  // Current legal limits and equipment are effective immediately; historical
  // speeding samples inform the model but cannot overrule a new speed control.
  const typical=Math.min(max,legal*(e.radar?0.97:1.04));
  const speed=observed&&observed.count?Math.min(max,e.radar?legal*.97:Math.max(typical,Math.min(observed.mean,legal*1.25))):typical;
  const rule=e.approach>=0?e.approach:0;
  return riskFactor(e,speed,urban,weather,m?.wear??0,rule,junctionVisibility(w,net,i,e.to,urban),
    (net[e.to]?.length??0)>2,0,0,capacity,recentVolume(m?.flowRate));
}
export type Hotspot={i:number;j:number;risk:number;queue:number;ratio:number};
export function roadHotspots(w:World,net:Net,o:Ops) {
  const urban=urbanTiles(w), all:Hotspot[]=[];
  // Observed road sections only for the priority list; the map can forecast
  // any visible road, including new roads without a single accident.
  for(const [key,m] of Object.entries(o.stats)){
    const [i,j]=key.split("-").map(Number),e=net[i]?.find(e=>e.to===j);
    if(!e||!e.lanes||!(e.mask&15))continue;
    const load=m.lanes.reduce((sum,n)=>sum+n,0);
    if(!load&&!m.queue&&!m.flowRate)continue;
    const ratio=directionalTraffic(e,load,recentVolume(m.flowRate)).ratio;
    const risk=forecastRoadRisk(w,net,i,e,m,o.weather,urban.has(i)||urban.has(j));
    if(risk>=2.5||ratio>=.85||m.queue>=3)all.push({i,j,risk,queue:m.queue,ratio});
  }
  return {
    congested:[...all].filter(a=>a.ratio>=.85||a.queue>=3).sort((a,b)=>b.queue-a.queue||b.ratio-a.ratio||a.i-b.i).slice(0,3),
    risky:[...all].filter(a=>a.risk>=2.5).sort((a,b)=>b.risk-a.risk||a.i-b.i).slice(0,3),
  };
}
