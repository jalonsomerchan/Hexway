import { defaults, type Net } from "./roads.ts";
import { dist, layer, near, X, Y, type World } from "./world.ts";
import { FOOTPATH, PEDESTRIAN_STREET, URBAN_ROAD, urbanTiles } from "./urban-zones.ts";

// Seed a street hierarchy at every town: two aligned through avenues (urban
// streets), a shorter cross-axis, and pedestrian-priority connections forming
// small blocks. The orientation follows the nearest neighbouring town rather
// than random tiles. Only local streets; never connect cities to one another.
export function initialUrbanNetwork(w: World): Net {
  const net: Net = {}, cells = urbanTiles(w);
  const local = (center: number, i: number) => i >= 0 && i < layer && X(i) < w.n && Y(i) < w.n &&
    dist(center,i) <= 4 && cells.has(i) && w.t[i] <= 2;
  const link = (a: number,b: number,type: number) => {
    if (!near(a).includes(b)) return;
    if (net[a]?.some(e=>e.to===b)) return;
    // Existing municipal streets are supplied at no initial cost and cannot be
    // sold for a refund. Player-funded improvements have normal costs/upkeep.
    for (const [i,j] of [[a,b],[b,a]]) (net[i] ??= []).push({...defaults(type),to:j,paid:0,ground:w.t[i]});
  };
  for (const c of w.cities) {
    const center = c.i;
    const neighbor = w.cities.filter(a=>a.i!==center).sort((a,b)=>dist(center,a.i)-dist(center,b.i)||a.i-b.i)[0];
    const axis = near(center).map((i,k)=>({k,d:neighbor?dist(i,neighbor.i):k})).sort((a,b)=>a.d-b.d||a.k-b.k)[0].k;
    const directions = [axis,(axis+3)%6,(axis+1)%6,(axis+4)%6];
    const ends = new Map<number, number>();
    for (let k=0;k<directions.length;k++) {
      const dir = directions[k], length = k<2 ? 4 : c.pop>=1800?3:2;
      let i=center;
      for(let d=1;d<=length;d++) {
        const j=near(i)[dir];
        if (!local(center,j)) break;
        link(i,j,URBAN_ROAD); i=j;
        if(d===2) ends.set(dir,i);
      }
    }
    // Connect neighbouring spokes around the edge of two compact blocks.
    for (const d of [axis,(axis+3)%6]) {
      const a=ends.get(d), b=ends.get((d+1)%6);
      if(a===undefined || b===undefined) continue;
      const middle=near(a).find(j=>local(center,j)&&dist(center,j)===2&&near(j).includes(b));
      if(middle===undefined)continue;
      link(a,middle,PEDESTRIAN_STREET);link(middle,b,PEDESTRIAN_STREET);
    }
    // Rare terrain exceptions still get a legal urban connection if possible.
    if(!net[center]) for(const j of near(center).filter(i=>local(center,i)).slice(0,2)) link(center,j,URBAN_ROAD);
  }
  return net;
}
export { FOOTPATH };
