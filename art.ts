import { urbanTiles } from "./urban-zones.ts";
import { pavement } from "./paving.ts";
import { straightPosition } from "./geometry.ts";
import { type World, id, xy, rand, dist, near, cityRadius } from "./world.ts";
import { type Net } from "./roads.ts";
export type C = CanvasRenderingContext2D;
export function canvas(w: number, h: number) {
  let b = document.createElement("canvas");
  b.width = Math.ceil(w);
  b.height = Math.ceil(h);
  return b.getContext("2d")!;
}
function rect(
  c: C,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  r = 0,
) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}
function dot(c: C, x: number, y: number, w: number, h: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, 7);
  c.fill();
}
function poly(c: C, color: string, ...p: number[]) {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.closePath();
  c.fill();
}
export function hex(c: C, x: number, y: number, r: number) {
  c.beginPath();
  for (let i = 0; i < 6; i++)
    c.lineTo(
      x + Math.sin((i * Math.PI) / 3) * r,
      y + Math.cos((i * Math.PI) / 3) * r,
    );
  c.closePath();
}
function tree(c: C, x: number, y: number, r: number) {
  c.save();
  c.translate(x, y);
  let s = 0.6 + r * 0.55;
  c.scale(s, s);
  dot(c, 2, 1, 6, 3, "#37735547");
  rect(c, -1, -5, 2, 7, "#835f49");
  if (r > 0.4) {
    poly(c, "#247959", -6, -2, 0, -16, 6, -2);
    poly(c, "#44a567", -6, -2, 0, -16, 0, -2);
    poly(c, "#60bd71", -4, -8, 0, -17, 0, -8);
  } else {
    dot(c, 0, -7, 6, 7, "#529e47");
    dot(c, -1, -9, 5, 5, r < 0.12 ? "#efc947" : "#91c94c");
  }
  c.restore();
}
function house(c: C, v: number, type: number, tall=false) {
  let big = v > 0.62,
    h = tall ? 22 : big ? 14 : 7,
    w = big ? 19 : 16,
    roof = ["#e56f49", "#57849e", "#ef9d45", "#d9553e", "#447995"][
      Math.floor(v * 5)
    ];
  rect(c, -w / 2 + 3, -2, w + 2, 9, "#49695042", 3);
  rect(c, -w / 2, -h, w, h + 3, "#fff6dc", 1);
  rect(c, w / 4, -h, w / 4, h + 3, "#d7c6a9");
  for (let y = -h + 2; y < 0; y += 5)
    for (let x = -w / 2 + 2; x < w / 2 - 2; x += 5)
      rect(c, x, y, 3, 3, "#47738a");
  rect(c, -2, -2, 4, 5, "#805a45");
  rect(c, -w / 2 - 1, -h - 9, w + 2, 11, roof, 2);
  rect(c, -w / 2 - 1, -h - 9, w + 2, 5, "#ffffff44", 1);
  if (big) {
    rect(c, 1, -h - 8, 6, 4, "#e1e9e9");
    rect(c, 2, -h - 7, 4, 2, "#809097");
  }
  if (type === 3 && big) {
    rect(c, -6, -h - 8, 3, 9, "white");
    rect(c, -9, -h - 5, 9, 3, "white");
  }
  if (type === 1 && big) {
    rect(c, -9, -18, 18, 16, "#84b8cf");
    for (let j = -16; j < 0; j += 4) rect(c, -8, j, 15, 2, "#416583");
    rect(c, -10, -22, 20, 6, "#f6eadc", 1);
  }
  if (type === 4) {
    rect(c, -10, -15, 21, 12, "#bec9cf", 2);
    for (let j = -8; j < 10; j += 4) rect(c, j, -15, 1, 11, "#899fa9");
    rect(c, -6, -2, 12, 5, "#546473");
  }
  if (type === 2) {
    rect(c, 4, -h - 16, 4, 12, "#b55d41");
    rect(c, 4, -h - 13, 4, 3, "white");
  }
}
export const tile = 32,
  H = tile * Math.sqrt(0.75);
export function sector(
  w: World,
  net: Net,
  bx: number,
  by: number,
  grid: boolean,
  quality: number,
) {
  let scale = quality === 0 ? 0.5 : quality === 1 ? 1 : 2,
    c = canvas(16 * tile * scale, 16 * H * scale);
  c.scale(scale, scale);
  c.fillStyle = "#b8df91";
  c.fillRect(0, 0, 512, 444);
  const urban = urbanTiles(w);
  let towns = w.cities.filter((a) => dist(a.i, id(bx + 8, by + 8)) < 17 + cityRadius(a));
  for (let pass = 0; pass < 2; pass++)
    for (let y = by - 2; y < by + 19; y++)
      for (let x = bx - 2; x < bx + 18; x++) {
        if (x < 0 || y < 0 || x >= w.n || y >= w.n) continue;
        let i = id(x, y),
          t = w.t[i],
          u = (x - bx + (y % 2) / 2) * tile,
          v = (y - by) * H,
          r = rand(i + w.seed),
          water = t === 4 || t === 5;
        if (!pass) {
          hex(c, u, v, 18.95);
          c.fillStyle = [
            "#b8df91",
            "#91cf82",
            "#c9d88b",
            "#bdcb95",
            "#59bfe5",
            "#59bfe5",
            "#87d5ba",
            "#72c689",
          ][t];
          c.fill();
          if (!water) {
            hex(c, u, v, 18.6);
            c.fillStyle =
              r > 0.5
                ? "rgba(246,239,123," + r * 0.14 + ")"
                : "rgba(70,174,116," + r * 0.23 + ")";
            c.fill();
          }
          if (water)
            near(i).forEach((j, k) => {
              if (![4, 5].includes(w.t[j])) {
                c.save();
                c.translate(u, v);
                c.rotate((k * Math.PI) / 3);
                rect(c, 11, -10, 5, 20, "#96dfeb", 1);
                rect(c, 14, -10, 3, 20, "#fff0ba", 1);
                c.restore();
              }
            });
          if (grid) {
            hex(c, u, v, 18.48);
            if (urban.has(i)) { c.fillStyle = "#f4d28f44"; c.fill(); }

            c.strokeStyle = "#35695244";
            c.lineWidth = 0.85;
            c.stroke();
          }
          continue;
        }
        if (!quality && t !== 0) continue;
        c.save();
        c.translate(u, v);
        let city = urban.has(i) && towns.find(
          (a) =>
            dist(i, a.i) <= (a.capital ? 8 : Math.min(cityRadius(a), 2.7 + a.pop / 1000)) ||
            (dist(i, a.i) <= Math.min(cityRadius(a), 4 + a.pop / 1000) &&
              near(i).some((j) => net[j]?.length)),
        );
        if (water) {
          rect(c, r * 14 - 10, 3, 6 + r * 8, 1.6, "#a7e7f6", 1);
          if (r > 0.6) rect(c, -9, -4, 7, 1.4, "#a7e7f6", 1);
        } else if (!net[i]) {
          if (city && r > 0.12) {
            // The pavement runs on a shared edge in staggered rows. Place
            // the building slightly back from that edge, leaving its road
            // and sidewalks legible on either side of the avenue.
            const centerX=xy(i)[0];
            const side=[...(x>0?[i-1]:[]),...(x+1<w.n?[i+1]:[])]
              .map(j=>straightPosition(net,j)?.[0])
              .find(x=>x!==undefined && Math.abs(centerX-x)===0.5);
            const setback=side===undefined?0:Math.sign(centerX-side)*3.2;
            c.translate(setback,0);
            house(c, r, city.type, !!city.capital && dist(i,city.i)<5 && r>0.45);
            if (r > 0.45) tree(c, setback>0?12:-12, 6, r * 0.7);
          } else if (t === 3 && r > 0.18) {
            c.translate(r * 8 - 4, 5 * r);
            c.scale(0.65 + r * 0.65, 0.55 + r * 0.86);
            poly(c, "#879987", -19, 9, 0, -24, 20, 9);
            poly(c, "#657c78", 0, -24, 20, 9, 3, 9);
            poly(c, "#fffef1", -10, -7, 0, -24, 10, -7, 4, -10, 0, -5, -5, -11);
          } else if (t === 1 || t === 7) {
            tree(c, -7, 0, r);
            tree(c, 7, 3, rand(i + 9));
            if (r > 0.3) tree(c, 0, 12, rand(i + 31));
          } else if (r > 0.86) tree(c, 3, 4, rand(i + 1));
          else {
            rect(c, -8, 3, 4, 2, "#78b96d88", 1);
            rect(c, -3, 0, 3, 2, "#78b96d88", 1);
            if (r < 0.19) {
              dot(c, 6, 4, 2, 2, "#fffbd9");
              dot(c, 2, 7, 1.6, 1.6, "#f8cb46");
            }
          }
        }
        c.restore();
      }
  return c.canvas;
}
export function roadArt(
  net: Net,
  keys: number[],
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  q: number,
) {
  let c = canvas(width * q, height * q);
  c.scale(
    ((c.canvas.width / width) * z) / 32,
    ((c.canvas.height / height) * z) / 32,
  );
  c.translate(-x * 32, -y * 32);
  c.lineCap = "round";
  pavement(c, net, keys);
  for (const i of keys) {
    const e = net[i][0];
    if (!e?.ring) continue;
    const [x, y] = xy(i),
      r = e.diameter === 2 ? 13 : 10;
    c.save();
    c.translate(x * 32, y * 32);
    dot(c, 0, 0, r + 1, r + 1, "#f8f2d9");
    dot(c, 0, 0, r, r, "#526272");
    if (e.ring === 2) {
      c.setLineDash([2, 2]);
      c.strokeStyle = "white";
      c.lineWidth = 0.55;
      c.beginPath();
      c.arc(0, 0, r - 3, 0, Math.PI * 2);
      c.stroke();
    }
    const a = r - (e.ring === 2 ? 7 : 5);
    dot(c, 0, 0, a, a, "#eae6cb");
    dot(c, 0, 0, a - 1, a - 1, "#80be62");
    for (let k = 0; k < 3; k++) {
      c.rotate((Math.PI * 2) / 3);
      poly(c, "white", r - 2, -2, r - 3, 1, r - 1, 1);
    }
    c.restore();
  }
  return c.canvas;
}
export function vehicle(v: number, color: string) {
  let c = canvas(64, 32);
  c.scale(2, 2);
  if (v >= 6) {
    rect(
      c,
      1,
      1,
      30,
      14,
      v === 8 ? "#f6a82a" : v === 6 ? "#295b9f" : "#ffffff",
      3,
    );
    rect(c, 21, 2, 5, 12, "#33475d", 1);
    rect(c, 17, 1, 3, 7, "#ff4331");
    rect(c, 17, 8, 3, 7, "#348df0");
    if (v === 7) {
      rect(c, 4, 6, 10, 4, "#e34134");
      rect(c, 7, 3, 4, 10, "#e34134");
    }
    if (v === 6) rect(c, 5, 3, 8, 10, "#fff");
    if (v === 8) {
      rect(c, 0, 2, 14, 12, "#515c67");
      rect(c, 1, 6, 12, 4, "#ffa619");
    }
    return c.canvas;
  }
  if (v > 3) {
    dot(c, 16, 8, 4, 4, color);
    if (v === 4) rect(c, 7, 7, 18, 2, "#263847");
    return c.canvas;
  }
  rect(c, 1, 2, 30, 14, "#293948", 4);
  rect(c, 1, 1, 30, 13, color, 4);
  rect(c, 20, 2, 5, 11, "#294754", 1);
  rect(c, 5, 2, 3, 11, "#294754", 1);
  if (v === 2) rect(c, 0, 0, 19, 15, "#fcf2d9", 2);
  if (v === 3) for (let x = 4; x < 19; x += 4) rect(c, x, 1, 2, 13, "#38566a");
  for (let y of [3, 10]) rect(c, 29, y, 2, 3, "#fffbd5");
  return c.canvas;
}
