import { straightPosition } from "./geometry.ts";
import { id, xy, type World } from "./world.ts";
import { ruralSurface } from "./road-classes.ts";
import type { Net } from "./roads.ts";

const hexHeight = Math.sqrt(0.75);
const palette = [
  0xb8df91, 0x91cf82, 0xc9d88b, 0xbdcb95, 0x59bfe5, 0x59bfe5, 0x87d5ba,
  0x72c689,
];
const miniPalette = [
  0xb5df8d, 0x60b87c, 0xc9ce87, 0x908e79, 0x42b9eb, 0x42b9eb, 0x86ccc5,
  0x49875d,
];
function rgb(data: Uint8ClampedArray, offset: number, color: number) {
  data[offset] = (color >> 16) & 255;
  data[offset + 1] = (color >> 8) & 255;
  data[offset + 2] = color & 255;
  data[offset + 3] = 255;
}
// Static terrain once per world, built directly into ImageData rather than
// issuing a quarter-million canvas drawing calls on each incident/road change.
export function miniTerrain(w: World) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = w.n;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(w.n, w.n);
  for (let y = 0; y < w.n; y++)
    for (let x = 0; x < w.n; x++)
      rgb(image.data, (y * w.n + x) * 4, miniPalette[w.t[id(x, y)]]);
  ctx.putImageData(image, 0, 0);
  return canvas;
}
export function overviewTerrain(w: World) {
  const scale = 3,
    canvas = document.createElement("canvas");
  canvas.width = w.n * scale;
  canvas.height = Math.ceil(w.n * hexHeight * scale);
  const ctx = canvas.getContext("2d")!,
    image = ctx.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++) {
    const row = Math.min(w.n - 1, Math.round(y / scale / hexHeight));
    for (let x = 0; x < canvas.width; x++) {
      const col = Math.max(
        0,
        Math.min(w.n - 1, Math.round(x / scale - (row & 1) * 0.5)),
      );
      rgb(image.data, (y * canvas.width + x) * 4, palette[w.t[id(col, row)]]);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
// At overview zoom roads are rendered using the same asphalt colours but
// simplified widths, backed by a single cached texture. At normal zoom all
// road strips, curves, lane paint and buildings remain the detailed sectors.
export function overviewMap(terrain: HTMLCanvasElement, w: World, net: Net) {
  const canvas = document.createElement("canvas");
  canvas.width = terrain.width;
  canvas.height = terrain.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(terrain, 0, 0);
  const scale = canvas.width / w.n;
  ctx.scale(scale, scale);
  ctx.lineCap = "round";
  const bands = [
    { color: "#dca574", width: 0.2, types: [8] },
    { color: "#299779", width: 0.24, types: [9] },
    {
      color: "#505e70",
      width: 0.35,
      types: [0, 1, 3, 4, 5, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 22, 23],
    },
    { color: ruralSurface(2)!, width: 0.41, types: [2] },
    { color: ruralSurface(25)!, width: 0.37, types: [25] },
    { color: "#b09368", width: 0.3, types: [20] },
    { color: "#a0a9aa", width: 0.35, types: [21] },
    { color: "#364c62", width: 0.58, types: [6, 24] },
  ];
  for (const band of bands) {
    ctx.beginPath();
    for (const k in net) {
      const i = +k,
        [x, y] = straightPosition(net,i) ?? xy(i);
      for (const e of net[i]) {
        if (i > e.to || !band.types.includes(e.type)) continue;
        const [u, v] = straightPosition(net,e.to) ?? xy(e.to);
        ctx.moveTo(x, y);
        ctx.lineTo(u, v);
      }
    }
    ctx.lineWidth = band.width;
    ctx.strokeStyle = band.color;
    ctx.stroke();
  }
  // The regional capital stays identifiable without hiding its streets.
  for (const city of w.cities) {
    if (!city.capital) continue;
    const [x, y] = xy(city.i);
    ctx.strokeStyle = "#edb75d";
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, Math.PI * 2);
    ctx.stroke();
  }
  return canvas;
}
