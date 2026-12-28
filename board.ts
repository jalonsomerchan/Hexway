import { intercityCenters, urbanTiles } from "./urban-zones.ts";
import { forecastRoadRisk } from "./incident-prevention.ts";
import { SpatialIndex, roadWindow, roadComponents } from "./spatial.ts";
import { overviewMap, overviewTerrain } from "./overview.ts";
import { observations, posted } from "./safety";
import type { Facility } from "./region.ts";
import { cfg } from "./config.ts";
import { trajectory, ringPose, section, pivot, straightPosition } from "./geometry.ts";
import { operations, direction } from "./operations";
import { pair, key } from "./mobility";
import { side } from "./roads";
import { duration, type Crossing } from "./crossings";
import {
  Application,
  Sprite,
  Texture,
  Container,
  Graphics,
  Text,
} from "pixi.js";
import { sector, roadArt, vehicle } from "./art.ts";
import { type World, xy, pick, X, Y, cityRadius, near, layer } from "./world.ts";
import { type Net } from "./roads.ts";
export const colors = ["#ff704b", "#2687d8", "#ffb623", "#9561c8", "#159e7a"];
export class Board {
  facilities: Facility[] = [];
  tripRoute: number[] = [];
  hitCars = new Map<number, [number, number]>();
  roadType = 5;
  intercity = new Set<number>();
  vehicleAt(x: number, y: number) {
    let found = -1,
      d = 12;
    for (const [id, p] of this.hitCars) {
      const delta = Math.hypot(x - p[0], y - p[1]);
      if (delta < d) {
        found = id;
        d = delta;
      }
    }
    return found;
  }
  // The text labels are offset from the city center, so route-building clicks on
  // the city tile itself keep working. Use the visible label's own bounds.
  cityLabelAt(x: number, y: number) {
    for (let k = this.labels.children.length - 1; k >= 0; k--) {
      const label = this.labels.children[k];
      const city = this.w.cities[k];
      if (
        !city ||
        !label.visible ||
        !label.renderable ||
        Math.abs(x - label.x) > 180 ||
        Math.abs(y - label.y) > 45
      )
        continue;
      const b = label.getLocalBounds();
      const xx = (x - label.x) / label.scale.x;
      const yy = (y - label.y) / label.scale.y;
      if (xx >= b.x && xx <= b.x + b.width && yy >= b.y && yy <= b.y + b.height)
        return city.i;
    }
    return -1;
  }
  refreshCities(cities: World["cities"]) {
    if (cities.some((a, k) => a.pop !== this.w.cities[k]?.pop)) {
      // City growth changes buildings only near the affected cities; do not
      // throw away every unrelated terrain/road sector each simulation week.
      const affected = new Set<string>();
      for (const [k, a] of cities.entries())
        if (a.pop !== this.w.cities[k]?.pop) {
          for (
            let x = Math.floor((X(a.i) - cityRadius(a) - 6) / 16) * 16;
            x <= X(a.i) + cityRadius(a) + 6;
            x += 16
          )
            for (
              let y = Math.floor((Y(a.i) - cityRadius(a) - 6) / 16) * 16;
              y <= Y(a.i) + cityRadius(a) + 6;
              y += 16
            )
              affected.add(`${x},${y}`);
        }
      this.w.cities = cities;
      this.invalidateSectors(affected);
      this.dirty = true;
    }
  }
  filter = -1;
  visibleKeys: number[] = [];
  ops = operations();
  time = 0;
  zone: number[] = [];
  weather = new Graphics();
  app = new Application();
  land = new Container();
  roads = new Container();
  paint = new Graphics();
  traffic = new Container();
  walkers = new Graphics();
  labels = new Container();
  speedLabels = new Container();
  speedPool: Text[] = [];
  sectors = new Map<string, Sprite>();
  roadIndex = new SpatialIndex<number>();
  carIndex = new SpatialIndex<number[]>();
  overviewBase?: HTMLCanvasElement;
  detailCamera = "";
  detailMovedAt = 0;
  overviewSprite?: Sprite;
  get minZoom() {
    if (this.w.n <= 256) return 4;
    return Math.max(
      0.5,
      Math.min(
        4,
        (innerWidth / this.w.n) * 0.94,
        (innerHeight / (this.w.n * Math.sqrt(0.75))) * 0.94,
      ),
    );
  }
  invalidateSectors(affected: Set<string>) {
    for (const [k, s] of this.sectors)
      if (affected.has(k.split(",").slice(0, 2).join())) {
        this.clear(s);
        this.sectors.delete(k);
      }
  }
  dropOverview() {
    if (this.overviewSprite) {
      this.clear(this.overviewSprite);
      this.overviewSprite = undefined;
    }
  }
  fleet: Sprite[] = [];
  textures = new Map<number, Texture>();
  w!: World;
  net: Net = {};
  x = 64;
  y = 55;
  z = 24;
  home = true;
  quality = 2;
  grid = false;
  mode = 0;
  selected = -1;
  preview: import("./interchanges.ts").Preview | null = null;
  path: number[] = [];
  previewX: number | undefined;
  unmet: Record<number, number> = {};
  served: number[] = [];
  density: Record<number, number[]> = {};
  cars: number[][] = [];
  old = new Map<number, number[]>();
  stamp = 0;
  dirty = true;
  overlay = true;
  animate = true;
  async init(el: HTMLElement) {
    await this.app.init({
      resizeTo: window,
      resolution: Math.min(devicePixelRatio, 2),
      autoDensity: true,
      background: "#c5e1b5",
      preference: "webgl",
    });
    el.append(this.app.canvas);
    this.app.stage.addChild(
      this.land,
      this.roads,
      this.paint,
      this.traffic,
      this.walkers,
      this.labels,
      this.speedLabels,
      this.weather,
    );
    this.app.ticker.add(() => {
      if (!this.w) return;
      if (this.dirty) this.draw();
      if (this.overlay) this.highlight();
      this.move();
    });
    window.addEventListener("resize", () => {
      this.dirty = true;
    });
  }
  clear(s: Sprite) {
    s.texture.destroy(true);
    s.destroy();
  }
  reset(w: World, net: Net, home = false) {
    this.sectors.forEach((s) => this.clear(s));
    this.sectors.clear();
    this.dropOverview();
    this.overviewBase = undefined;
    this.w = w;
    this.home = home;
    this.ops = operations();
    this.cars = [];
    this.carIndex.rebuild([], (a) => a[1]);
    this.facilities = [];
    this.tripRoute = [];
    this.hitCars.clear();
    this.old.clear();
    this.labels.removeChildren().forEach((a) => a.destroy({ children: true }));
    for (let a of w.cities) {
      let group = new Container(),
        txt = new Text({
          text: a.capital ? "★ "+a.name+" · Capital" : a.name,
          style: {
            fontFamily: "Nunito Sans Variable, sans-serif",
            fontSize: 14,
            fontWeight: "900",
            fill: "#22374a",
          },
          resolution: 2,
        }),
        b = txt.width + 40;
      let g = new Graphics()
        .roundRect(-b / 2, -15, b, 31, 16)
        .fill({ color: 0x214835, alpha: 0.18 })
        .roundRect(-b / 2, -17, b, 30, 15)
        .fill(a.capital ? 0xffe6ad : 0xfffef7)
        .circle(-b / 2 + 15, -2, 5)
        .fill(colors[a.type]);
      txt.anchor.set(0.5);
      txt.position.set(8, -2);
      group.addChild(g, txt);
      this.labels.addChild(group);
    }
    [this.x, this.y] = xy(w.cities[0].i);
    let [u, v] = xy(
      w.cities.slice(1).sort((a, b) => {
        let d = (i: number) => Math.hypot(xy(i)[0] - this.x, xy(i)[1] - this.y);
        return d(a.i) - d(b.i);
      })[0].i,
    );
    this.z = Math.max(
      w.n > 256 ? this.minZoom : 7,
      Math.min(
        26,
        (innerWidth - 75) / (Math.abs(u - this.x) + 5),
        (innerHeight - (w.n > 256 ? 540 : 435)) / (Math.abs(v - this.y) + 5),
      ),
    );
    this.x = (u + this.x) / 2;
    this.y = (v + this.y) / 2 + (w.n > 256 ? 145 : 107) / this.z;
    this.change(net);
  }
  change(net: Net) {
    let affected = new Set<string>();
    for (let k of new Set([...Object.keys(this.net), ...Object.keys(net)])) {
      let i = +k;
      if (this.net[i] === net[i]) continue;
      let [u, v] = xy(i);
      for (let x of [-2, 2])
        for (let y of [-2, 2])
          affected.add(
            [
              Math.floor((u + x) / 16) * 16,
              Math.floor((v + y) / 13.8564) * 16,
            ].join(),
          );
    }
    this.invalidateSectors(affected);
    this.net = net;
    this.intercity = intercityCenters(this.w, roadComponents(net));
    this.roadIndex.rebuild(Object.keys(net).map(Number), (i) => i);
    this.dropOverview();
    this.dirty = true;
  }
  get left() {
    return this.x - innerWidth / 2 / this.z;
  }
  get top() {
    return this.y - innerHeight / 2 / this.z;
  }
  point(x: number, y: number) {
    const u = this.left + x / this.z, v = this.top + y / this.z;
    const cell = pick(u,v,this.w.n);
    if (cell === undefined) return cell;
    // The logical owner may be on either side of the shared edge. Select
    // shifted road nodes by their visible position, without changing tile picks elsewhere.
    let hit = cell, best = 0.44;
    for (const i of [cell,...near(cell)]) {
      if (i < 0 || X(i)>=this.w.n || Y(i)>=this.w.n) continue;
      for (const z of [0,layer,2*layer]) {
        const p = straightPosition(this.net,i+z);
        if (!p) continue;
        const d = Math.hypot(u-p[0],v-p[1]);
        if (Math.abs(u-p[0])<0.24 && d<best) { best=d; hit=i; }
      }
    }
    return hit;
  }
  zoom(f: number, x = innerWidth / 2, y = innerHeight / 2) {
    let z = this.z;
    this.z = Math.min(105, Math.max(this.minZoom, z * f));
    this.pan(
      ((x - innerWidth / 2) * (1 - z / this.z) * -this.z) / z,
      ((y - innerHeight / 2) * (1 - z / this.z) * -this.z) / z,
    );
  }
  pan(dx: number, dy: number) {
    this.x = Math.max(0, Math.min(this.w.n, this.x - dx / this.z));
    this.y = Math.max(0, Math.min(this.w.n * 0.866, this.y - dy / this.z));
    this.dirty = true;
  }
  draw(eager = false) {
    if (this.home) {
      this.z = Math.max(innerWidth / 60, innerHeight / 40);
      this.x = innerWidth < 700 ? 72 : 62;
      this.y = 55;
    }
    const z = this.z,
      x = this.left,
      y = this.top,
      r = x + innerWidth / z,
      b = y + innerHeight / z;
    const large = this.w.n > 256 && !this.home;
    // Normal detail is unchanged at the same camera scale. The full-world
    // overview is a permanent low-cost underlay while new sectors are loaded.
    if (large) {
      if (!this.overviewSprite) {
        this.overviewBase ??= overviewTerrain(this.w);
        this.overviewSprite = new Sprite(
          Texture.from(overviewMap(this.overviewBase, this.w, this.net)),
        );
        this.land.addChildAt(this.overviewSprite, 0);
      }
      this.overviewSprite.position.set(-x * z, -y * z);
      this.overviewSprite.width = this.w.n * z;
      this.overviewSprite.height = this.w.n * Math.sqrt(0.75) * z;
    }
    const detail = !large || z >= 10 || eager;
    const camera = [this.x, this.y, z, innerWidth, innerHeight].join();
    if (camera !== this.detailCamera) {
      this.detailCamera = camera;
      this.detailMovedAt = performance.now();
    }
    const deferDetail =
      large && !eager && performance.now() - this.detailMovedAt < 120;
    // Match old asset quality at equal zoom; overview alone handles the new
    // lower scales. Full-detail benchmark can request eager sector completion.
    const q = z < 10 ? 0 : z < 35 ? 1 : this.quality;
    const used = new Set<string>();
    const missing: { i: number; j: number; k: string }[] = [];
    const place = (i: number, j: number, k: string) => {
      const s = this.sectors.get(k);
      if (!s) return;
      used.add(k);
      this.sectors.delete(k);
      this.sectors.set(k, s); // LRU touch
      s.visible = true;
      s.position.set((i - x) * z, (j * Math.sqrt(0.75) - y) * z);
      s.width = 16 * z + 0.4;
      s.height = 16 * Math.sqrt(0.75) * z + 0.4;
      const rk = k + ",road",
        road = this.sectors.get(rk);
      if (road) {
        used.add(rk);
        this.sectors.delete(rk);
        this.sectors.set(rk, road);
        road.visible = true;
        road.position.copyFrom(s.position);
        road.width = s.width;
        road.height = s.height;
      }
    };
    if (detail)
      for (
        let i = Math.max(0, Math.floor(x / 16) * 16);
        i <= r && i < this.w.n;
        i += 16
      )
        for (
          let j = Math.max(0, Math.floor(y / 13.8564) * 16);
          j * 0.866 <= b && j < this.w.n;
          j += 16
        ) {
          const k = [i, j, q, this.grid].join();
          if (this.sectors.has(k)) place(i, j, k);
          else missing.push({ i, j, k });
        }
    // During fast panning only rasterise the closest missing sector(s) this
    // frame. Existing cached detail or the overview fills all other areas.
    missing.sort(
      (a, b) =>
        (a.i + 8 - this.x) ** 2 +
        ((a.j + 8) * 0.866 - this.y) ** 2 -
        ((b.i + 8 - this.x) ** 2 + ((b.j + 8) * 0.866 - this.y) ** 2),
    );
    const deadline = performance.now() + 7;
    let completed = 0;
    for (const { i, j, k } of missing) {
      if (deferDetail) break;
      if (
        large &&
        !eager &&
        completed &&
        (completed >= 1 || performance.now() >= deadline)
      )
        break;
      const s = new Sprite(
        Texture.from(sector(this.w, this.net, i, j, this.grid, q)),
      );
      this.land.addChild(s);
      this.sectors.set(k, s);
      const list = roadWindow(
        this.roadIndex,
        i,
        j * 0.866,
        i + 16,
        (j + 16) * 0.866,
        1,
      );
      if (list.length) {
        const road = new Sprite(
          Texture.from(
            roadArt(
              this.net,
              list,
              i,
              j * Math.sqrt(0.75),
              32,
              512,
              16 * 32 * Math.sqrt(0.75),
              q || 0.5,
            ),
          ),
        );
        this.roads.addChild(road);
        this.sectors.set(k + ",road", road);
      }
      place(i, j, k);
      completed++;
    }
    // Reuse recently visited textures; bound both atlas pixels and sprite count.
    // Visible sectors never get evicted, and terrain/road pairs remain atomic.
    const bytes = (s: Sprite) => s.texture.width * s.texture.height * 4;
    let cachedBytes = 0;
    for (const [k, s] of this.sectors) {
      s.visible = used.has(k);
      cachedBytes += bytes(s);
    }
    const budget = (innerWidth <= 800 ? 48 : 96) * 1024 * 1024;
    const maxSprites = 400;
    if (cachedBytes > budget || this.sectors.size > maxSprites)
      for (const k of [...this.sectors.keys()]) {
        if (cachedBytes <= budget && this.sectors.size <= maxSprites) break;
        if (used.has(k)) continue;
        const base = k.endsWith(",road") ? k.slice(0, -5) : k;
        for (const key of [base, base + ",road"]) {
          const s = this.sectors.get(key);
          if (!s) continue;
          cachedBytes -= bytes(s);
          this.clear(s);
          this.sectors.delete(key);
        }
      }
    this.labels.children.forEach((g, k) => {
      const [u, v] = xy(this.w.cities[k].i),
        px = (u - x) * z,
        py = (v - y) * z - Math.min(69, z * 2.35);
      g.visible =
        px >= -100 &&
        px <= innerWidth + 100 &&
        py >= -60 &&
        py <= innerHeight + 60;
      if (g.visible) {
        g.position.set(px, py);
        g.scale.set(Math.min(1, z / 15 + 0.25));
      }
    });
    this.drawCrossings();
    this.visibleKeys = roadWindow(this.roadIndex, x, y, r, b, 2);
    this.dirty = completed < missing.length;
    this.overlay = true;
  }
  highlight() {
    let g = this.paint.clear(),
      z = this.z;
    let pos = (i: number) => {
      let [x, y] = straightPosition(this.net,i) ?? xy(i);
      return [(x - this.left) * z, (y - this.top) * z] as const;
    };
    let labelCount = 0;
    const urbanRisk = this.mode===14?urbanTiles(this.w):null;
    if (this.mode)
      for (let k of this.visibleKeys) {
        let i = +k,
          [n = 0, s = 0, q = 0] = this.density[i] ?? [],
          [x, y] = pos(i);
        for (let e of this.net[i]) {
          if (this.filter !== -1 && e.type !== this.filter) continue;
          const stat = this.ops.stats[key(i, e.to)];
          if (stat) {
            n = stat.lanes.reduce((sum, value) => sum + value, 0);
            s = stat.sum;
            q = stat.queue;
          }
          let [a, b] = pos(e.to),
            f = [
              0,
              n / 4,
              n / Math.max(1, e.lanes) / 4,
              n ? 1 - s / n / e.speed : 0,
              q / 3,
              0,
              0,
              e.paid / 500,
              e.lanes ? 0 : 1,
              this.ops.stats[key(i, e.to)]?.accidents || 0,
              (this.ops.stats[key(i, e.to)]?.wear || 0) / 100,
              e.zone === 63 ? 0 : 1,
            ][this.mode];
          const obs = stat ? observations(stat) : null;
          const currentLimit = posted(e, 0, this.ops.weather, n);
          const shade =
            this.mode === 12
              ? currentLimit <= 30
                ? 0x00c993
                : currentLimit <= 50
                  ? 0xffbe24
                  : currentLimit <= 90
                    ? 0xea7529
                    : 0x267ae6
              : this.mode === 13
                ? !obs?.count
                  ? 0x9ca5ac
                  : obs.excess > 20
                    ? 0xeb5038
                    : obs.excess >= 5
                      ? 0xffbe24
                      : 0x00c993
                : this.mode === 14
                  ? (()=> {
                    const risk=forecastRoadRisk(this.w,this.net,i,e,stat,this.ops.weather,!!(urbanRisk?.has(i)||urbanRisk?.has(e.to)));
                    return !risk?0x9ca5ac:risk>2.5?0xeb5038:risk>1?0xffbe24:0x00c993;
                  })()
                  : f > 0.66
                    ? 0xeb5038
                    : f > 0.33
                      ? 0xffbe24
                      : 0x00c993;
          if (this.mode === 12 && z >= 35 && e.lanes && labelCount < 120) {
            const back = this.net[e.to]?.find((f) => f.to === i);
            if (
              !back?.lanes ||
              posted(
                back,
                0,
                this.ops.weather,
                this.ops.stats[key(e.to, i)]?.lanes.reduce(
                  (sum, val) => sum + val,
                  0,
                ) || 0,
              ) !== currentLimit ||
              i < e.to
            ) {
              let txt = this.speedPool[labelCount];
              if (!txt) {
                txt = new Text({
                  text: "",
                  style: {
                    fontFamily: "Nunito Sans Variable, sans-serif",
                    fontSize: 12,
                    fontWeight: "900",
                    fill: "#fff",
                    stroke: { color: "#17374a", width: 3 },
                  },
                  resolution: 2,
                });
                txt.anchor.set(0.5);
                this.speedPool.push(txt);
                this.speedLabels.addChild(txt);
              }
              const value = String(currentLimit);
              if (txt.text !== value) txt.text = value;
              txt.position.set(
                x + (a - x) * 0.47 - (b - y) * 0.12,
                y + (b - y) * 0.47 + (a - x) * 0.12,
              );
              txt.visible = true;
              labelCount++;
            }
          }
          g.moveTo(x, y)
            .lineTo((a + x) / 2, (b + y) / 2)
            .stroke({
              width: z * 0.29,
              color: shade,
            });
        }
      }
    for (let n = labelCount; n < this.speedPool.length; n++)
      this.speedPool[n].visible = false;
    if (this.mode === 5 || this.mode === 6)
      for (let a of this.w.cities)
        g.circle(...pos(a.i), z).fill({
          color: (
            this.mode === 5 ? !this.unmet[a.i] : this.served.includes(a.i)
          )
            ? 0x00c993
            : 0xeb5038,
          alpha: 0.65,
        });
    if (!this.home)
      for (let a of this.w.cities)
        if (!this.intercity.has(a.i))
          g.circle(...pos(a.i), z * 0.32)
            .fill(0xffffff)
            .circle(...pos(a.i), z * 0.21)
            .fill(colors[a.type]);
    if (this.selected >= 0)
      g.circle(...pos(this.selected), z * 0.52).stroke({
        width: 3,
        color: 0xff9d20,
      });
    const pathPos = (i:number) => this.previewX === undefined ? pos(i) :
      [(this.previewX-this.left)*z,(xy(i)[1]-this.top)*z] as const;
    if (this.path.length) {
      g.circle(...pathPos(this.path[0]), z * 0.35).fill(0x109965);
      g.moveTo(...pathPos(this.path[0]));
      for (let i of this.path) g.lineTo(...pathPos(i));
      g.stroke({
        color: 0xffffff,
        width: z * 0.53,
        cap: "round",
        join: "round",
      });
      g.moveTo(...pathPos(this.path[0]));
      for (let i of this.path) g.lineTo(...pathPos(i));
      g.stroke({
        color: 0x079969,
        width: z * (this.roadType === 6 ? 0.65 : 0.36),
        cap: "round",
        join: "round",
      });
    }
    if (this.path.length > 1 && z > 12) {
      for (let k = 1; k < this.path.length; k++) {
        const [x, y] = pathPos(this.path[k - 1]),
          [u, v] = pathPos(this.path[k]),
          dx = (u - x) * 0.15,
          dy = (v - y) * 0.15,
          m = (x + u) / 2,
          n = (y + v) / 2;
        g.moveTo(m - dx - dy, n - dy + dx)
          .lineTo(m + dx, n + dy)
          .lineTo(m - dx + dy, n - dy - dx)
          .stroke({ color: 0xffffff, width: 1.6 });
        if (![1, 15].includes(this.roadType))
          g.moveTo(m + dx + dy, n + dy - dx)
            .lineTo(m - dx, n - dy)
            .lineTo(m + dx - dy, n + dy + dx)
            .stroke({ color: 0xffffff, width: 1.6, alpha: 0.75 });
      }
    }
    if (this.tripRoute.length > 1) {
      g.moveTo(...pos(this.tripRoute[0]));
      for (const i of this.tripRoute) g.lineTo(...pos(i));
      g.stroke({ color: 0x00d7ef, width: Math.max(3, z * 0.18), alpha: 0.9 });
    }
    for (const f of this.facilities) {
      const [x, y] = pos(f.i);
      if (x < -30 || y < -30 || x > innerWidth + 30 || y > innerHeight + 30)
        continue;
      const r = Math.max(9, Math.min(21, z * 0.42)),
        hue = f.connected ? 0x158b80 : 0xc67b23;
      g.roundRect(x - r, y - r, r * 2, r * 2, 4)
        .fill(0xffffff)
        .roundRect(x - r + 2, y - r + 2, r * 2 - 4, r * 2 - 4, 3)
        .fill(hue);
      if (f.kind === 5) {
        g.rect(x - r * 0.18, y - r * 0.55, r * 0.36, r * 1.1)
          .fill(0xffffff)
          .rect(x - r * 0.55, y - r * 0.18, r * 1.1, r * 0.36)
          .fill(0xffffff);
      } else if (f.kind === 3) {
        g.moveTo(x - r * 0.65, y - r * 0.1)
          .lineTo(x, y - r * 0.65)
          .lineTo(x + r * 0.65, y - r * 0.1)
          .closePath()
          .fill(0xffffff)
          .rect(x - r * 0.47, y - r * 0.1, r * 0.94, r * 0.58)
          .fill(0xffffff)
          .rect(x - r * 0.15, y + r * 0.05, r * 0.3, r * 0.43)
          .fill(hue);
      } else if (f.kind === 2 || f.kind === 4) {
        g.rect(x - r * 0.48, y - r * 0.35, r * 0.95, r * 0.7)
          .fill(0xffffff)
          .rect(x - r * 0.25, y - r * 0.15, r * 0.2, r * 0.18)
          .fill(hue)
          .rect(x + r * 0.1, y - r * 0.15, r * 0.2, r * 0.18)
          .fill(hue);
      } else if (f.kind === 1) {
        g.moveTo(x - r * 0.55, y + r * 0.25)
          .lineTo(x - r * 0.55, y - r * 0.25)
          .lineTo(x + r * 0.55, y - r * 0.25)
          .lineTo(x + r * 0.55, y + r * 0.25)
          .stroke({ color: 0xffffff, width: 2 });
        g.rect(x - r * 0.5, y - r * 0.1, r, r * 0.25).fill(0xffffff);
      } else {
        g.roundRect(x - r * 0.48, y - r * 0.5, r * 0.68, r, 2)
          .fill(0xffffff)
          .rect(x - r * 0.38, y - r * 0.36, r * 0.47, r * 0.3)
          .fill(hue);
        g.moveTo(x + r * 0.18, y - r * 0.2)
          .lineTo(x + r * 0.52, y)
          .lineTo(x + r * 0.52, y + r * 0.4)
          .stroke({ color: 0xffffff, width: 2 });
      }
      if (!f.connected)
        g.circle(x + r * 0.75, y - r * 0.75, 3.8).fill(0xffe45c);
    }
    if (this.preview) {
      for (const [list, color] of [
        [this.preview.links, 0x039e74],
        [this.preview.remove, 0xf6a01a],
        [this.preview.bad, 0xe54432],
      ] as const)
        for (const [i, j] of list) {
          const [x, y] = pos(i),
            [u, v] = pos(j);
          if (i === j) {
            g.circle(x, y, 0.5 * z).fill({ color, alpha: 0.8 });
            continue;
          }
          g.moveTo(x, y)
            .lineTo(u, v)
            .stroke({
              width: z * 0.45,
              color: 0xffffff,
              alpha: 0.9,
              cap: "round",
            });
          g.moveTo(x, y)
            .lineTo(u, v)
            .stroke({ width: z * 0.33, color, alpha: 0.84, cap: "round" });
          if (z > 11) {
            const a = Math.atan2(v - y, u - x),
              dx = Math.cos(a) * z * 0.11,
              dy = Math.sin(a) * z * 0.11,
              m = (x + u) / 2,
              n = (y + v) / 2;
            g.moveTo(m - dx - dy, n - dy + dx)
              .lineTo(m + dx, n + dy)
              .lineTo(m - dx + dy, n - dy - dx)
              .stroke({ width: 1.6, color: 0xffffff });
          }
        }
      for (const i of this.preview.rounds)
        g.circle(...pos(i), z * 0.4)
          .fill(0xffffff)
          .circle(...pos(i), z * 0.31)
          .fill(0x12916c)
          .circle(...pos(i), z * 0.14)
          .fill(0xc0e595);
    }
    for (const i of this.zone)
      g.circle(...pos(i), z * 0.49).fill({ color: 0x8155ea, alpha: 0.6 });
    if (z >= 6 || this.w.n <= 256)
      for (const k of this.visibleKeys) {
        const i = +k,
          [x, y] = pos(i);
        if (x < -z || y < -z || x > innerWidth + z || y > innerHeight + z)
          continue;
        for (const e of this.net[i]) {
          const [u, v] = pos(e.to);
          if (e.rev && i < e.to) {
            const d = this.ops.directions[pair(i, e.to)],
              a = (d?.owner ?? direction(e, i, this.time)) === i ? 1 : -1;
            const dx = (u - x) * a * 0.14,
              dy = (v - y) * a * 0.14,
              m = (x + u) / 2,
              n = (y + v) / 2;
            g.circle(m, n, z * 0.16).fill(0x263244);
            if (d?.until) g.circle(m, n, z * 0.09).fill(0xff673a);
            else
              g.moveTo(m - dx, n - dy)
                .lineTo(m + dx, n + dy)
                .lineTo(m - dy * 0.5, n + dx * 0.5)
                .stroke({ color: 0x50f097, width: 2 });
          }
          if (e.toll && z > 12) {
            const m = (x + u) / 2,
              n = (y + v) / 2;
            g.roundRect(m - 6, n - 5, 12, 10, 2)
              .fill(0xf4c357)
              .rect(m - 2, n - 3, 4, 6)
              .fill(0x24414b);
          }
          if (e.variableLimit && z > 18) {
            const m = x + (u - x) * 0.58 - (v - y) * 0.32,
              n = y + (v - y) * 0.58 + (u - x) * 0.32;
            g.roundRect(m - 7, n - 6, 14, 12, 2)
              .fill(0x263244)
              .circle(m, n, 4)
              .stroke({ color: 0xf35d48, width: 1.8 });
          }
          if ((e.guideTo ?? -1) >= 0 && z > 13) {
            const dx = (u - x) * 0.13,
              dy = (v - y) * 0.13,
              m = x + (u - x) * 0.27 - (v - y) * 0.3,
              n = y + (v - y) * 0.27 + (u - x) * 0.3;
            g.roundRect(m - 8, n - 6, 16, 12, 2)
              .fill(0x137cad)
              .moveTo(m - dx, n - dy)
              .lineTo(m + dx, n + dy)
              .lineTo(m - dy * 0.4, n + dx * 0.4)
              .stroke({ color: 0xffffff, width: 1.7 });
          }
          if (e.panel && z > 13) {
            const warn = e.panel === 2 || !!this.ops.panels[key(i, e.to)];
            const m = x + (u - x) * 0.35 - (v - y) * 0.34,
              n = y + (v - y) * 0.35 + (u - x) * 0.34;
            g.roundRect(m - 8, n - 5, 16, 10, 2)
              .fill(0x263244)
              .moveTo(m - 5, n)
              .lineTo(m + 4, n)
              .lineTo(m + 1, n - 3)
              .stroke({ color: warn ? 0xffbe24 : 0x62eea0, width: 2 });
          }
        }
      }
    for (const k in this.ops.manualClosures) {
      if (!this.ops.manualClosures[k]) continue;
      const [i,j]=k.split("-").map(Number), [x,y]=pos(i), [b,d]=pos(j);
      const u=(x+b)/2, v=(y+d)/2;
      if (u < -20 || v < -20 || u > innerWidth+20 || v > innerHeight+20) continue;
      g.moveTo(x,y).lineTo(b,d).stroke({color:0xdd3c36,width:Math.max(3,z*.16),alpha:.85});
      const r=Math.max(6,Math.min(11,z*.28));
      g.circle(u,v,r+1).fill(0xffffff).circle(u,v,r).fill(0xc3292d)
        .roundRect(u-r*.7,v-r*.18,r*1.4,r*.36,1).fill(0xffffff);
    }
    for (const a of this.ops.incidents) {
      const [x, y] = pos(a.i),
        [b, d] = pos(a.j),
        u = (x + b) / 2,
        v = (y + d) / 2;
      if (u < -16 || v < -16 || u > innerWidth + 16 || v > innerHeight + 16)
        continue;
      if (z > 42 && a.start <= this.time && a.kind !== 2) {
        const dx = (b - x) / z,
          dy = (d - y) / z;
        for (const sign of [-1, 1]) {
          const cx = u + sign * dx * z * 0.26,
            cy = v + sign * dy * z * 0.26;
          g.roundRect(cx - 6, cy - 3, 12, 7, 2)
            .fill(sign === 1 ? 0xffab2a : 0xdf403b)
            .rect(cx, cy - 2, 3, 5)
            .fill(0x333e58);
        }
      }
      g.circle(u, v, 11)
        .fill(0xffffff)
        .circle(u, v, 9)
        .fill(a.kind === 2 ? 0xf9a130 : 0xdc4234);
      g.moveTo(u, v - 5)
        .lineTo(u, v + 1)
        .stroke({ width: 2.5, color: 0xffffff })
        .circle(u, v + 5, 1.4)
        .fill(0xffffff);
    }
    const fog = this.weather.clear();
    if (this.ops.weather) {
      fog.rect(0, 0, innerWidth, innerHeight).fill({
        color: this.ops.weather === 1 ? 0x3674ac : 0xf7fbff,
        alpha: this.ops.weather === 1 ? 0.13 : 0.32,
      });
      if (this.ops.weather === 1) {
        for (let k = 0; k < 110; k++) {
          const x = (k * 151) % innerWidth,
            y = (k * 41 + (this.animate ? this.time * 120 : 0)) % innerHeight;
          fog.moveTo(x, y).lineTo(x - 3, y + 10);
        }
        fog.stroke({ color: 0xe9fbff, alpha: 0.5, width: 1 });
      }
    }
    this.overlay = false;
  }
  crossings: Crossing[] = [];
  crossingTime = 0;
  crossingFrame(crossings: Crossing[], time: number) {
    this.crossings = crossings;
    this.crossingTime = time;
    this.drawCrossings();
  }
  drawCrossings() {
    const crossings = this.crossings,
      time = this.crossingTime;
    const g = this.walkers.clear();
    for (const { i, j, at, start } of crossings) {
      const [x, y] = pivot(this.net,i),
        [u, v] = pivot(this.net,j),
        z = this.z;
      const d = ((time - start) / duration - 0.5) * 0.95;
      const a = (x + (u - x) * at - (v - y) * d - this.left) * z,
        b = (y + (v - y) * at + (u - x) * d - this.top) * z;
      if (a < -8 || b < -8 || a > innerWidth + 8 || b > innerHeight + 8)
        continue;
      g.circle(a, b, z * 0.078)
        .fill(0x243849)
        .circle(a, b, z * 0.047)
        .fill(0xffcc81);
    }
  }
  update(cars: number[][]) {
    this.old = new Map(this.cars.map((a) => [a[0], a]));
    this.cars = cars;
    this.carIndex.rebuild(cars, (a) => a[1]);
    this.stamp = performance.now();
  }
  move() {
    this.hitCars.clear();
    let count = 0,
      z = this.z,
      f = this.animate ? Math.min(1, (performance.now() - this.stamp) / 50) : 1;
    const left = this.left,
      top = this.top,
      width = innerWidth,
      height = innerHeight;
    const visible =
      z < 3
        ? []
        : this.carIndex.query(
            left,
            top,
            left + width / z,
            top + height / z,
            2 + 20 / z,
          );
    for (let a of visible) {
      let [id, i, j, t, v, l] = a,
        o = this.old.get(id);
      if (o && o[1] === i) t = o[3] + (t - o[3]) * f;
      let [u, b] = xy(i),
        [x, y] = xy(j),
        dx = (u + (x - u) * t - left) * z,
        dy = (b + (y - b) * t - top) * z;
      if (dx < -20 || dy < -20 || dx > width + 20 || dy > height + 20) continue;
      let prev = a[7] ?? -1,
        next = a[8] ?? -1;
      if (o && o[1] === i) l = o[5] + (l - o[5]) * f;
      let pose = trajectory(
        this.net,
        prev,
        i,
        j,
        next,
        t,
        l,
        v === 5 && this.net[i]?.find((e) => e.to === j)?.type !== 8,
      );
      if (a[9] >= 0 && next >= 0) {
        const progress =
          o && o[9] >= 0 && o[1] === i ? o[9] + (a[9] - o[9]) * f : a[9];
        pose = ringPose(
          j,
          side(j, i),
          side(j, next),
          progress,
          this.net[j]?.[0]?.diameter || 1,
          a[10],
          section(this.net, i, j).offset(l),
          section(this.net, j, next).offset(a[11] ?? 0),
        );
      }
      const angle = pose.angle;
      dx = (pose.x - left) * z;
      dy = (pose.y - top) * z;
      let k = v * 5 + (id % 5);
      if (!this.textures.has(k))
        this.textures.set(
          k,
          Texture.from(
            vehicle(
              v,
              ["#ff4e3b", "#ffe14a", "#ffffff", "#5ccaff", "#ff9753"][id % 5],
            ),
          ),
        );
      let s = (this.fleet[count] ??= this.traffic.addChild(new Sprite()));
      count++;
      s.visible = true;
      s.texture = this.textures.get(k)!;
      s.anchor.set(0.5);
      s.rotation = angle;
      s.width = z * cfg.lengths[v];
      s.height = z * (v === 5 ? 0.12 : 0.087);
      s.position.set(dx, dy);
      this.hitCars.set(id, [dx, dy]);
    }
    for (let i = count; i < this.fleet.length; i++)
      this.fleet[i].visible = false;
  }
}
