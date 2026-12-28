import { defaults, type Net } from "./roads.ts";
import { verticalTrace } from "./vertical-roads.ts";
import {
  cityRadius,
  dist,
  id,
  xy,
  layer,
  near,
  X,
  Y,
  type World,
} from "./world.ts";
import {
  FOOTPATH,
  PEDESTRIAN_STREET,
  URBAN_ROAD,
  urbanTiles,
} from "./urban-zones.ts";

// A small pair of streets, rather than a pre-built grid. The player expands
// each neighbourhood. A capital starts with longer avenues, not a ring road.
export function initialUrbanNetwork(w: World): Net {
  const net: Net = {},
    cells = urbanTiles(w);
  const link = (a: number, b: number, type: number, straightX?: number) => {
    if (net[a]?.some((e) => e.to === b)) return;
    // Municipal infrastructure: no initial player cost, refund or upkeep.
    for (const [i, j] of [[a, b], [b, a]])
      (net[i] ??= []).push({
        ...defaults(type),
        to: j,
        paid: 0,
        ground: w.t[i],
        ...(straightX === undefined ? {} : { straightX }),
      });
  };
  for (const c of w.cities) {
    const center = c.i;
    const radius = Math.min(c.capital ? 8 : c.pop >= 1900 ? 3 : 2, cityRadius(c));
    const local = (i: number, margin = radius) =>
      i >= 0 &&
      i < layer &&
      X(i) < w.n &&
      Y(i) < w.n &&
      dist(center, i) <= margin &&
      cells.has(i) &&
      w.t[i] <= 2;
    const neighbor = w.cities
      .filter((a) => a.i !== center)
      .sort((a, b) => dist(center, a.i) - dist(center, b.i) || a.i - b.i)[0];
    const axis = near(center)
      .map((i, k) => ({ k, d: neighbor ? dist(i, neighbor.i) : k }))
      .sort((a, b) => a.d - b.d || a.k - b.k)[0].k;
    // Select the viable pair of crossing axes; on a capital with a barrier,
    // prefer a longer uninterrupted second avenue over an isolated fragment.
    const path = (d: number) => {
      const result = [center];
      let i = center;
      for (let l = 0; l < radius; l++) {
        const j = near(i)[d];
        if (!local(j)) break;
        result.push(j);
        i = j;
      }
      return result;
    };
    const axes = [0, 1, 2].map((offset) => {
      const k = (axis + offset) % 6;
      return { k, paths: [path(k), path((k + 3) % 6)] };
    });
    const length = (entry: typeof axes[number]) =>
      entry.paths.reduce((sum, p) => sum + p.length - 1, 0);
    const primary = c.capital
      ? [...axes].sort((a,b) => length(b) - length(a))[0]
      : axes[0];
    const secondary = axes.filter((entry) => entry !== primary)
      .sort((a,b) => length(b) - length(a))[0];

    // Horizontal streets use the ordinary east/west hex neighbours. The
    // north/south avenue uses the same boundary-aware geometry as manual
    // vertical construction. Keep the two axes centered on the town centre.
    // The endpoint rows have matching parity; never use a diagonal last tile.
    const centerX = xy(center)[0];
    const northSouth = [-1,1].map(sign => {
      for (let rows = radius - radius % 2; rows >= 2; rows -= 2) {
        const y = Y(center) + sign*rows;
        if (y<0 || y>=w.n) continue;
        const end = id(X(center),y);
        const p = verticalTrace(w,net,center,end,URBAN_ROAD);
        if (!p.length || !p.every(i=>local(i))) continue;
        // The entire pavement must lie inside the municipality, including the
        // other half of the shared edge and any nearby terrain barrier.
        if (p.some(i => {
          if (xy(i)[0]===centerX) return false;
          const other = id(X(i)+(xy(i)[0]<centerX?1:-1),Y(i));
          return !local(other);
        })) continue;
        return p;
      }
      return [center];
    });
    const horizontal=[path(0),path(3)];
    const combined=[...horizontal,...northSouth];
    const armsLength=combined.reduce((sum,p)=>sum+p.length-1,0);
    // Difficult geography may clip a straight avenue. Fall back to the
    // longest usable conventional axes rather than make a zigzag/force a bridge.
    const orthogonal = northSouth.some(p=>p.length>1) &&
      horizontal.some(p=>p.length>1) &&
      armsLength >= (c.capital ? 16 : 6) &&
      (!c.capital || combined.some(p=>p.length>=8));
    const reachable = new Set([center]);
    const addPath = (p:number[],type:number,straightX?:number) => {
      for (let k=1;k<p.length;k++) {
        link(p[k-1],p[k],type,straightX);
        if(type===URBAN_ROAD) reachable.add(p[k]);
      }
    };
    if (orthogonal) {
      for(const p of horizontal) addPath(p,URBAN_ROAD);
      for(const p of northSouth) addPath(p,URBAN_ROAD,centerX);
    } else {
      for(const p of [...primary.paths,...secondary.paths]) addPath(p,URBAN_ROAD);
    }

    // One small side street per town (two in the capital). Prefer a genuinely
    // straight horizontal branch off the vertical avenue; leave building space
    // and expansion to the player. No ornamental triangular detours or grids.
    let count=0;
    const alleyLimit=c.capital?2:1, margin=Math.min(radius+1,cityRadius(c));
    const candidates=[...reachable].filter(i=>i!==center)
      .sort((a,b)=>{
        const aligned=(i:number)=>Number(xy(i)[0]===centerX && Y(i)!==Y(center));
        const score=(i:number)=>Number((net[i]?.length??0)>=2)*4+aligned(i)*3;
        return score(b)-score(a) || dist(center,a)-dist(center,b) || a-b;
      });
    const usedRows=new Set<number>();
    for(const i of candidates) {
      if(count>=alleyLimit) break;
      if(usedRows.has(Y(i))) continue;
      const directions=((w.seed+c.i+count)&1)?[0,3]:[3,0];
      const j=directions.map(d=>near(i)[d]).find(j=>local(j,margin)&&!net[j]);
      if(j===undefined) continue;
      link(i,j,PEDESTRIAN_STREET);
      usedRows.add(Y(i));
      count++;
    }
    // A clipped city still gets a connected pedestrian access.
    if(!count) outer: for(const i of [center,...candidates])
      for(const j of near(i)) if(local(j,margin)&&!net[j]){
        link(i,j,PEDESTRIAN_STREET);
        break outer;
      }

    for (const i of reachable) {
      const arms = net[i] ?? [];
      if (arms.length < 3) continue;
      const urban = arms.filter((e) => e.type === URBAN_ROAD);
      if (urban.length < 2) continue;
      for (const e of urban) e.cross = true;
    }
  }
  return net;
}
export { FOOTPATH };
