import { X,Y,id,near,layer,type World } from "./world.ts";
import { cost, planCityRoad, buildCityRoad, type Net } from "./roads.ts";
import { cityRoadType, urbanTiles } from "./urban-zones.ts";
import { verticalTrace } from "./vertical-roads.ts";
import { problem } from "./mobility.ts";
import { turnAngle } from "./geometry.ts";

type Ray = {path:number[]; vertical:boolean};

// Generated links have fewer bends wherever geography allows it. Search
// simple one-turn alternatives along the three hex axes and the new N/S axis;
// keep the existing planner as a safe fallback near obstacles or long detours.
export function generatedCorridor(w:World,net:Net,start:number,end:number,type:number) {
  const baseline=planCityRoad(w,start,end,type,false,net);
  if(baseline.length<2) return {net,path:baseline};
  const cells=urbanTiles(w);
  const maxSteps=baseline.length-1+Math.max(2,Math.floor((baseline.length-1)*.12));
  function price(path:number[]) {
    let sum=0;
    for(let k=1;k<path.length;k++){
      const actual=cityRoadType(w,cells,path[k-1],path[k],type);
      if(actual===null) return Infinity;
      sum+=cost(actual,w.t[path[k]]);
    }
    return sum;
  }
  const maxCost=price(baseline)*1.15;
  function rays(origin:number) {
    const result=new Map<number,Ray>([[origin,{path:[origin],vertical:false}]]);
    for(let d=0;d<6;d++){
      const path=[origin];
      for(let k=0;k<maxSteps;k++){
        const i=path.at(-1)!,j=near(i)[d];
        if(j<0||j>=layer||X(j)>=w.n||Y(j)>=w.n||w.t[j]===7||
          cityRoadType(w,cells,i,j,type)===null) break;
        path.push(j);
        result.set(j,{path:[...path],vertical:false});
      }
    }
    for(const dir of [-1,1]) for(let rows=2;rows<=maxSteps;rows+=2){
      const y=Y(origin)+dir*rows;
      if(y<0||y>=w.n)break;
      const p=verticalTrace(w,net,origin,id(X(origin),y),type);
      if(!p.length)break;
      result.set(p.at(-1)!,{path:p,vertical:true});
    }
    return result;
  }
  const a=rays(start),b=rays(end);
  const candidates: {parts:number[][];path:number[];cost:number;vertical:number}[]=[];
  for(const [join,r] of a){
    const s=b.get(join);
    if(!s)continue;
    const tail=[...s.path].reverse(),path=[...r.path,...tail.slice(1)];
    if(path.length>maxSteps+1 || new Set(path).size!==path.length)continue;
    const total=price(path);
    if(total>maxCost)continue;
    candidates.push({parts:[r.path,tail].filter(p=>p.length>1),path,cost:total,
      vertical:Number(r.vertical)+Number(s.vertical)});
  }
  // Prefer one uninterrupted segment, then shorter/lower-cost routes. The
  // selected corridor must actually be straighter than the baseline network.
  const baselineNet=buildCityRoad(w,net,baseline,type).next;
  const bends=(n:Net,path:number[])=>path.slice(1,-1).reduce((sum,i,k)=>sum+Number(turnAngle(n,path[k],i,path[k+2])!==0),0);
  const baseBends=bends(baselineNet,baseline);
  if(baseBends===0)return {net:baselineNet,path:baseline};
  candidates.sort((r,s)=>r.parts.length-s.parts.length||r.path.length-s.path.length||r.cost-s.cost||s.vertical-r.vertical||r.path.join(",").localeCompare(s.path.join(",")));
  for(const candidate of candidates){
    let next=net;
    for(const p of candidate.parts){
      const r=buildCityRoad(w,next,p,type);
      if(r.error){next=net;break;}
      next=r.next;
    }
    if(next===net || problem(next))continue;
    if(bends(next,candidate.path)<baseBends)return{net:next,path:candidate.path};
  }
  return {net:baselineNet,path:baseline};
}
