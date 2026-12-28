import { IncidentPanel, IncidentCenter } from "./incidents-ui";
import { generatedCorridor } from "./generated-roads";
import { verticalTrace, verticalGesture, verticalAlignment } from "./vertical-roads";
import { pivot } from "./geometry";
import { urbanTiles, urbanConstructionProblem, urbanRestriction, PEDESTRIAN_STREET, intercityCenters } from "./urban-zones";
import { roadComponents } from "./spatial";
import { track, analyticsPrivacy } from "./analytics";
import { initialUrbanNetwork } from "./urban";
import { roadCatalog, structureCatalog, isMotorway } from "./config.ts";
import { CityModal, CityDirectory } from "./city-modal";
import type { CityActive } from "./city-stats";
import { roadProfile, roadSafetyGrade, ruralSurface, wearSpeedFactor } from "./road-classes";
import { miniTerrain } from "./overview";
import { constructionPlan, workNotices } from "./construction";
import {
  BuildBubble,
  JunctionEditor,
  RoadSafety,
  SafetyStats,
} from "./safety-ui";
import {
  FacilityCard,
  CityCard,
  TripCard,
  RegionStats,
  type Trip,
} from "./region-ui";
import {
  facilityNames,
  prepareScenario,
  scenarioNames,
  scenarioDescriptions,
} from "./region";
import { Fuel, MapPin } from "lucide-react";
import { Batch, Catalog } from "./tools-ui";
import { selection, choose } from "./batch";
import { layout, snap, type Preview } from "./interchanges";
import { Waypoints } from "lucide-react";
import { bonusNames } from "./challenges";
import { Advanced, Environment, titles, CirclePreview } from "./advanced";
import { RoadOptions } from "./road-options-ui";
import { problem, ring, updatePair, pair } from "./mobility";
import type { Command } from "./operations";

import { xy } from "./world";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import {
  Trophy,
  Infinity as Infinite,
  Play,
  Settings,
  Volume2,
  VolumeX,
  ChevronRight,
  Shuffle,
  X,
  Plus,
  Minus,
  Hand,
  Construction,
  TrafficCone,
  Trash2,
  ChartColumn,
  Search,
  Undo2,
  Redo2,
  House,
  Users,
  Coins,
  Pause,
  CalendarDays,
  Target,
  Check,
  Map as MapIcon,
  ArrowRight,
} from "lucide-react";
import "@fontsource-variable/nunito-sans";
import "./style.css";
import { Board, colors } from "./board";
import {
  generate,
  layer,
  X as col,
  Y,
  defaultMapSize,
  mapPresets,
  mapBudget,
} from "./world";
import { cfg, names, vehicles, terrain } from "./config";
import {
  buildCityRoad as build,
  planCityRoad as plan,
  upkeep,
  defaults,
  side,
  type Net,
  type Rules,
} from "./roads";
import { objective, score } from "./economy";
import { initial } from "./sim";
import { save, newSaveId, type Save } from "./save";
import { SavedGames } from "./saved-games";
import { registerPwa, hasPwaUpdate, subscribePwaUpdate } from "./pwa";
import { installGamepad, padDefaults } from "./gamepad";
const board = new Board(),
  fmt = (a: number) =>
    a.toLocaleString("es-ES", {
      maximumFractionDigits: 0,
      useGrouping: "always",
    }),
  clock = (t: number) =>
    new Date((t * 7 * 86400000) / cfg.week).toISOString().slice(11, 16);
let worker: Worker,
  game: Save,
  history: { net: Net; cost: number }[] = [],
  future: typeof history = [],
  clipboard: Rules | undefined,
  audio: AudioContext;
const use = create(() => ({
    batch: selection(),
    params: layout,
    center: -1,
    home: true,
    scenario: 0,
    trip: null as Trip | null,
    modal: "",
    selectedCity: -1,
    cityActive: { time: 0, sites: {} } as CityActive,
    tool: 0,
    gamepadInput: false,
    touchInput: window.matchMedia("(pointer: coarse)").matches,
    seed: 0,
    n: defaultMapSize,
    free: false,
    road: 19,
    cheap: false,
    path: [] as number[],
    cell: -1,
    index: 0,
    level: 0,
    speed: 1,
    demand: 1,
    state: initial(),
    msg: "",
    revision: 0,
    zone: [] as number[],
    zmask: 63,
    delivery: false,
    pending: null as null | {
      net: Net;
      cost: number;
      anchor?: number;
      title?: string;
    },
    brush: 0,
    filter: -1,
    mode: 0,
    settings: {
      sound: true,
      animate: true,
      grid: false,
      quality: 2,
      ...padDefaults,
      ...JSON.parse(localStorage.hexSettings || "{}"),
    },
  })),
  set = use.setState,
  get = use.getState;
let timeout = 0;
function notify(msg: string) {
  set({ msg });
  clearTimeout(timeout);
  timeout = window.setTimeout(() => set({ msg: "" }), 3500);
}
function click() {
  if (!get().settings.sound) return;
  audio ??= new AudioContext();
  let a = audio.createOscillator(),
    g = audio.createGain();
  a.frequency.value = 520;
  g.gain.value = 0.035;
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.09);
  a.connect(g).connect(audio.destination);
  a.start();
  a.stop(audio.currentTime + 0.1);
}
function settings(p: object) {
  let s = { ...get().settings, ...p };
  localStorage.hexSettings = JSON.stringify(s);
  set({ settings: s });
  board.quality = s.quality;
  board.animate = s.animate;
  tool(get().tool);
}
function tool(i: number) {
  if (get().msg.startsWith("Une los puntos")) set({ msg: "" });
  set({
    batch: selection(),
    center: -1,
    trip: null,
    zone: [],
    pending: null,
    tool: i,
    brush: 0,
    path: [],
    cell: -1,
    index: 0,
    level: 0,
  });
  worker?.postMessage({ inspect: -1 });
  board.tripRoute = [];
  board.grid = i === 1 || i === 7 || i === 6 || get().settings.grid;
  board.dirty = true;
}
function modal(m = "") {
  set({ modal: m });
  worker?.postMessage({ speed: m && !get().home ? 0 : get().speed });
}
function openCity(i: number) {
  if (get().home || !board.w.cities.some((c) => c.i === i)) return;
  set({ selectedCity: i });
  modal("city");
}
function run(
  w: ReturnType<typeof generate>,
  net: Net,
  home: boolean,
  s?: Save,
  scenario = 0,
) {
  worker?.terminate();
  if (!s && !home) net = initialUrbanNetwork(w);
  history = [];
  future = [];
  board.reset(w, net, home);
  board.filter = -1;
  set({ filter: -1 });
  board.mode = 0;
  tool(0);
  game = s ?? {
    id: newSaveId(),
    createdAt: Date.now(),
    version: 2,
    seed: w.seed,
    n: w.n,
    cities: w.cities,
    net,
    free: home || get().free,
    state: initial(),
    demand: 1,
  };
  if (!home) game.lastPlayedAt = Date.now();
  if (!s && !home) game.state.cash = mapBudget(w.n);
  if (!s && !home && scenario) {
    const p = prepareScenario(w, scenario);
    net = p.net;
    game.net = net;
    game.state.region = p.region;
    game.state.cash = p.cash;
    game.demand = p.demand;
    board.change(net);
  }
  set({
    home,
    modal: "",
    selectedCity: -1,
    cityActive: { time: game.state.time, sites: {} },
    mode: 0,
    state: game.state,
    demand: game.demand,
    speed: 1,
    free: game.free,
    seed: w.seed,
    n: home ? defaultMapSize : w.n,
    msg: "",
  });
  if (!home && !s) {
    track("game_start");
    track(game.free ? "mode_endless" : "mode_normal");
  }
  worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  const activeWorker = worker;
  let latestFlows = game.state.region.flows;
  let latestCitySites = game.state.cityTraffic.sites;
  let latestActive: CityActive = { time: game.state.time, sites: {} };
  let stamp = 0,
    leaving = false,
    alert = 0;
  worker.onmessage = async ({ data: d }) => {
    if (worker !== activeWorker) return;
    d.s.ops.stats ??= board.ops.stats;
    if (d.s.region.flows) latestFlows = d.s.region.flows;
    d.s.region.flows = latestFlows;
    if (d.s.cityTraffic.sites) latestCitySites = d.s.cityTraffic.sites;
    d.s.cityTraffic.sites = latestCitySites;
    if (d.cityActive) latestActive = d.cityActive;
    board.ops = d.s.ops;
    board.facilities = d.s.region.facilities;
    board.refreshCities(d.cities);
    board.tripRoute = d.trip?.route ?? [];
    board.overlay = true;
    board.time = d.s.time;
    board.update(d.cars);
    board.crossingFrame(d.s.crossings, d.s.time);
    board.density = d.density;
    board.unmet = d.s.unmet;
    board.served = d.s.served;
    if (board.mode || d.s.ops.weather || d.s.ops.incidents.length)
      board.overlay = true;
    if (home) return;
    if (d.lost)
      notify(
        "La restricción elimina accesos entre ciudades para " +
          vehicles[d.lost - 1].toLowerCase() +
          ".",
      );
    if (performance.now() - stamp > 200 || !get().speed || d.save) {
      stamp = performance.now();
      if (
        stamp > alert &&
        Object.values(d.density as Record<number, number[]>).some(
          (a) => a[2] >= 5,
        )
      ) {
        notify("Cola importante · Consulta Estadísticas → Colas");
        alert = stamp + 30000;
      }
      const completedWorks = workNotices(get().state.ops.incidents).filter(
        ({ event }) =>
          event.project !== undefined &&
          event.end <= d.s.time &&
          !d.s.ops.incidents.some(
            (a: { project?: number }) => a.project === event.project,
          ),
      );
      if (completedWorks.length) {
        const total = completedWorks.reduce((n, w) => n + w.links, 0);
        notify(
          `${completedWorks.length === 1 ? "Obra terminada" : "Obras terminadas"} · ${total} tramo${total === 1 ? "" : "s"} completado${total === 1 ? "" : "s"}`,
        );
      }
      if (d.s.ops.safety.accidents > get().state.ops.safety.accidents) {
        track("accident");
        notify(
          d.s.ops.safety.lastCause +
            " · pulsa el aviso para gestionar" +
            (game.free ? "" : " · −" + d.s.ops.safety.lastLoss + " monedas"),
        );
      }
      if ((d.s.ops.responseBonuses??0)>(get().state.ops.responseBonuses??0))
        notify("Tráfico mantenido durante incidencia · +"+(d.s.ops.responseBonuses-get().state.ops.responseBonuses)+" monedas");
      if (d.s.ops.safety.bonus > get().state.ops.safety.bonus)
        notify("Objetivo de seguridad · +" + cfg.safetyBonus + " monedas");
      if (d.s.ops.goals.won.length > get().state.ops.goals.won.length)
        notify(bonusNames[d.s.ops.goals.won.at(-1)] + " · +" + cfg.bonus);
      if (d.s.wins > get().state.wins) {
        track("challenge_complete");
        notify("Objetivo conseguido · +1.500 · Red avanzada disponible");
      }
      if (
        d.s.region.facilities.length > get().state.region.facilities.length &&
        !home
      )
        notify("Nueva infraestructura · " + d.s.region.facilities.at(-1).name);
      if (d.s.region.development.grants > get().state.region.development.grants)
        notify(
          "Financiación regional · +" +
            (d.s.region.development.grants -
              get().state.region.development.grants) +
            " monedas",
        );
      if (d.s.region.scenarioWon && !get().state.region.scenarioWon) {
        track("level_complete", {outcome: "win"});
        notify("Escenario completado · +2.000");
      }
      if (d.s.bad >= cfg.grace && get().state.bad < cfg.grace)
        track("game_end", {outcome: "loss"});
      w.cities = d.cities;
      set({ state: d.s, trip: d.trip ?? null, cityActive: latestActive });
      if (d.s.bad >= cfg.grace) set({ modal: "lost", speed: 0 });
    }
    if (d.save) {
      try {
        const demand = get().demand;
        const progressed = d.save.time > game.state.time ||
          d.save.cash !== game.state.cash ||
          d.save.spent !== game.state.spent ||
          JSON.stringify(d.save.ops.manualClosures) !== JSON.stringify(game.state.ops.manualClosures) ||
          demand !== game.demand || d.modified;
        const snapshot: Save = {
          ...game, net: d.net, state: d.save, cities: d.cities, demand,
          lastPlayedAt: progressed ? Date.now() : game.lastPlayedAt,
        };
        game = snapshot;
        await save(snapshot);
        if (worker === activeWorker && leaving && d.exit) demo();
      } catch {
        leaving = false;
        notify("No se pudo guardar la partida");
      }
    }
  };
  worker.postMessage({
    w,
    net,
    free: game.free,
    state: game.state,
    speed: home ? 2 : 1,
    demand: home ? 2 : game.demand,
  });
  worker.onmessageerror = () => notify("Error de simulación");
  leave = () => {
    leaving = true;
    worker.postMessage({ speed: 0, save: true, exit: true });
  };
  if (!home) {
    worker.postMessage({ save: true });
    if (!s)
      notify(
        "Las ciudades ya tienen calles. Une sus accesos con carreteras interurbanas.",
      );
  }
}
let leave = () => {};
function demo(seed = 0) {
  let w = generate(seed, 128, true),
    net: Net = initialUrbanNetwork(w),
    a = w.cities;
  for (let [i, j] of [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [0, 2],
    [1, 4],
    [2, 5],
    [0, 6],
  ]) {
    net = generatedCorridor(w,net,a[i].i,a[j].i,19).net;
  }
  run(w, net, true);
}
function send(command: Command) {
  if (
    ["work", "later"].includes(command.action) &&
    !game.free &&
    get().state.cash < cfg.repair * command.value
  )
    return notify("Presupuesto insuficiente");
  worker.postMessage({ command, save: true });
}
function preview(net: Net, cost: number, anchor?: number, title?: string) {
  const issue = problem(net) || urbanConstructionProblem(board.w, board.net, net);
  if (issue) return notify(issue);
  if (!cost && anchor === undefined) return change(net, cost);
  set({ pending: { net, cost, anchor, title } });
}
function change(net: Net, cost: number, record = true, construction = record) {
  const issue = problem(net) || urbanConstructionProblem(board.w, board.net, net);
  if (issue && record) return notify(issue);
  if (!game.free && get().state.cash < cost && cost > 0)
    return notify("Presupuesto insuficiente");
  if (record) {
    history.push({ net: board.net, cost });
    if (history.length > 60) history.shift();
    future = [];
  }
  if (board.w.cities.some((a) => board.net[a.i] && !net[a.i]))
    notify("Una ciudad ha perdido su acceso a la red");
  const changed = Array.from(
    new Set([...Object.keys(board.net), ...Object.keys(net)]),
  )
    .map(Number)
    .filter((i) => board.net[i] !== net[i]);
  // Counts a confirmed player construction, not initial municipal roads or per-frame updates.
  if (record && construction && changed.some(i => net[i]?.some(e => !board.net[i]?.some(before => before.to === e.to)))) {
    track("road_built");
    const before = intercityCenters(board.w, roadComponents(board.net));
    const after = intercityCenters(board.w, roadComponents(net));
    for (const i of after) if (!before.has(i)) track("city_connected");
  }
  board.change(net);
  worker.postMessage({ changed, net, price: cost, construction, save: true });
  set({
    revision: get().revision + 1,
    path: [],
    state: { ...get().state, cash: get().state.cash - (game.free ? 0 : cost) },
  });
}
function undo(redo = false) {
  let a = redo ? future : history,
    b = redo ? history : future,
    v = a.at(-1);
  if (v) {
    if (!game.free && -v.cost > get().state.cash && v.cost < 0)
      return notify("Saldo insuficiente");
    a.pop();
    b.push({ net: board.net, cost: -v.cost });
    change(v.net, -v.cost, false, redo);
  }
}
function focus(i: number) {
  [board.x, board.y] = xy(i);
  board.dirty = true;
}
function select(i: number, drag = false, endpointOnly = false) {
  if (i === undefined) return;
  let { path, tool: t, road, cheap } = get();
  if (t === 6) {
    const b = get().batch;
    set({ batch: choose(b, board.net, i + b.level * layer) });
    return;
  }
  if (t === 7) {
    set({ pending: null });
    const { center, rotation } = snap(board.net, i);
    set({ center, params: { ...get().params, rotation } });
    return;
  }
  if (get().zone.length) {
    const zone = get().zone;
    if (board.net[i] && i !== zone[0])
      set({
        zone: zone.includes(i) ? zone.filter((a) => a !== i) : [...zone, i],
      });
    return;
  }
  if (get().brush && t === 2) {
    let edges = board.net[i],
      speed = get().brush;
    if (edges?.some((a) => a.speed !== speed))
      change({ ...board.net, [i]: edges.map((a) => ({ ...a, speed: a.type === PEDESTRIAN_STREET ? Math.min(30,speed) : speed })) }, 0);
    return;
  }
  if (t === 1) {
    if (road === 14) return set({ path: [i] });
    if (board.w.t[i] === 7) return notify("Espacio protegido");
    if (endpointOnly) {
      // Touch construction always plans once from a fixed start to the chosen end.
      // A third tap changes the destination; it never creates intermediate waypoints.
      if (!path.length || i === path[0]) return set({ path: [i] });
      const p = plan(board.w, path[0], i, road, cheap, board.net);
      if (!p.length) return notify("Sin trazado viable. " + urbanRestriction);
      return set({ path: p });
    }
    if (!path.length || (!drag && path.length > 1)) return set({ path: [i] });
    if (!cheap && verticalGesture(path,i)) {
      const straight = verticalTrace(board.w,board.net,path[0],i,road);
      if (straight.length) return set({path:straight});
    }
    if (path.includes(i))
      return set({ path: path.slice(0, path.indexOf(i) + 1) });
    let p = plan(board.w, path.at(-1)!, i, road, cheap, board.net);
    if (!p.length) return notify("Sin trazado viable. " + urbanRestriction);
    set({ path: [...path, ...p.slice(1)] });
  } else {
    let level = [0, 1, 2].find((k) => board.net[i + k * layer]) ?? 0;
    set({ cell: i, index: 0, level });
  }
}
// Mouse, touch and gamepad share exactly the same selection and inspection rules.
function mapClick(x: number, y: number, endpointOnly: boolean, hit = board.point(x, y), downX = x, downY = y) {
  if (get().home || get().modal || get().pending) return;
  const cityLabel = [0, 4, 5].includes(get().tool) ? board.cityLabelAt(x, y) : -1;
  if (cityLabel >= 0 && cityLabel === board.cityLabelAt(downX, downY)) {
    openCity(cityLabel);
    return;
  }
  if (get().tool === 1) {
    select(hit, false, endpointOnly);
    return;
  }
  const ev = get().state.ops.incidents.find((a) => {
    const [u, v] = pivot(board.net,a.i), [b, d] = pivot(board.net,a.j);
    return Math.hypot(((u + b) / 2 - board.left) * board.z - x,
      ((v + d) / 2 - board.top) * board.z - y) < 14;
  });
  if (ev) {
    tool(4);
    set({ cell: ev.i % layer, level: Math.floor(ev.i / layer),
      index: Math.max(0, board.net[ev.i]?.findIndex((a) => a.to === ev.j) ?? 0) });
    return;
  }
  const car = get().tool === 0 && board.z >= 14 ? board.vehicleAt(x, y) : -1;
  if (car >= 0) {
    set({ cell: -1 });
    worker.postMessage({ inspect: car });
  } else {
    worker.postMessage({ inspect: -1 });
    set({ trip: null });
    select(hit, false, endpointOnly);
  }
}
function gamepadControls() {
  installGamepad({
    settings: () => get().settings,
    home: () => get().home,
    locked: () => !!(get().modal || get().pending),
    scope: () => document.querySelector<HTMLElement>("dialog[open], .shade .dialog") ?? document.querySelector<HTMLElement>(".build-bubble"),
    pan: (dx, dy) => board.pan(dx, dy),
    zoom: (f, x, y) => board.zoom(f, x, y),
    select: (x, y) => mapClick(x, y, true),
    map: () => board.app.canvas,
    minimap: (el, x, y) => moveMinimap(el, x, y),
    hover: (x, y) => {
      const i = board.point(x, y);
      if (i === undefined) return null;
      const [u, v] = xy(i), a = (u - board.left) * board.z, b = (v - board.top) * board.z;
      // Do not highlight the nearest edge tile from outside the world.
      return Math.hypot(a - x, b - y) <= board.z * .62 ? { x: a, y: b, size: board.z } : null;
    },
    cancel: () => {
      const a = get();
      if (a.modal === "lost") return;
      if (a.modal) modal();
      else if (a.pending) set({ pending: null });
      else if (a.path.length) set({ path: [] });
      else if (a.tool !== 0 || a.cell >= 0 || a.trip) tool(0);
    },
    roads: () => { if (get().tool !== 1) tool(1); },
    inspect: (x, y) => { tool(4); if (document.elementFromPoint(x, y) === board.app.canvas) mapClick(x, y, true); },
    cycleTool: (delta) => {
      const tools = [0, 1, 2, 3, 4, 5, 6, 7];
      const i = Math.max(0, tools.indexOf(get().tool));
      let next = tools[(i + delta + tools.length) % tools.length];
      if (next === 7 && !get().free && get().state.region.tier < 1)
        next = tools[(i + delta * 2 + tools.length) % tools.length];
      tool(next);
    },
    center: () => { if (board.w.cities[0]) focus(board.w.cities[0].i); },
    grid: () => {
      const s = { ...get().settings, grid: !get().settings.grid };
      localStorage.hexSettings = JSON.stringify(s);
      set({ settings: s });
      board.grid = [1, 6, 7].includes(get().tool) || s.grid;
      board.dirty = true;
    },
    pause: () => modal("settings"),
    speed: () => { const speeds = [0, 1, 2, 4]; speed(speeds[(speeds.indexOf(get().speed) + 1) % speeds.length]); },
    hint: () => get().home ? "Cruceta · menú    A · elegir    B · volver"
      : get().modal || get().pending || document.querySelector(".build-bubble")
        ? "Cruceta · elegir    A · confirmar    B · cancelar"
        : "A · seleccionar    B · volver    X · construir    Y · inspección    LB/RB · herramientas    LT/RT · zoom",
    mode: (active) => set({ gamepadInput: active }),
  });
}
function controls() {
  let p = new Map<number, PointerEvent>(),
    last = -1,
    moved = false,
    multi = false,
    span = 0,
    mouseButton = -1;
  let el = board.app.canvas;
  const release = (e: PointerEvent) => {
    p.delete(e.pointerId);
    span = 0;
    if (!p.size) {
      moved = false;
      multi = false;
      mouseButton = -1;
    }
  };
  el.onpointerdown = (e) => {
    if (get().home) return;
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2) return;
    el.setPointerCapture(e.pointerId);
    const touch = e.pointerType !== "mouse";
    if (get().touchInput !== touch) set({ touchInput: touch });
    if (!p.size) {
      moved = false;
      multi = false;
      mouseButton = touch ? -1 : e.button;
      span = 0;
      last = board.point(e.clientX, e.clientY);
      if (
        get().tool === 6 &&
        get().batch.mode === 1 &&
        (touch || e.button === 0)
      )
        set({ batch: { ...get().batch, anchor: -1 } });
    }
    p.set(e.pointerId, e);
    if (p.size > 1) {
      // Even if fingers never move, this gesture must not count as a tap.
      multi = moved = true;
      if (p.size === 2) {
        const [a, b] = Array.from(p.values());
        span = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      }
    }
  };
  el.onpointermove = (e) => {
    let old = p.get(e.pointerId);
    if (!old) return;
    let dx = e.clientX - old.clientX,
      dy = e.clientY - old.clientY;
    if (!moved && Math.hypot(dx, dy) < (e.pointerType === "mouse" ? 4 : 9))
      return;
    p.set(e.pointerId, e);
    moved = true;
    if (p.size === 2) {
      let [a, b] = Array.from(p.values()),
        d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (span && d)
        board.zoom(
          d / span,
          (a.clientX + b.clientX) / 2,
          (a.clientY + b.clientY) / 2,
        );
      span = d;
    } else if (p.size > 2) {
      return;
    } else if (multi || (get().tool === 1 && e.pointerType !== "mouse")) {
      // On phones/tablets a one-finger drag pans, even when building a road.
      board.pan(dx, dy);
    } else if (
      e.pointerType === "mouse" &&
      mouseButton === 2 &&
      e.buttons === 2
    ) {
      // The right mouse button always moves the camera, regardless of the active tool.
      board.pan(dx, dy);
    } else if (
      get().tool === 6 &&
      get().batch.mode === 1 &&
      e.buttons === 1 &&
      mouseButton !== 2
    ) {
      const i = board.point(e.clientX, e.clientY);
      if (i !== last) {
        if (get().batch.anchor < 0) select(last);
        const steps = Math.ceil((Math.hypot(dx, dy) * 2) / board.z);
        let previous = last;
        for (let k = 1; k <= steps; k++) {
          const cell = board.point(
            old.clientX + (dx * k) / steps,
            old.clientY + (dy * k) / steps,
          );
          if (cell !== previous && board.net[cell + get().batch.level * layer])
            select(cell, true);
          previous = cell;
        }
        last = i;
      }
    } else if (
      (get().tool === 1 &&
        e.pointerType === "mouse" &&
        mouseButton === 0 &&
        e.buttons === 1) ||
      (get().tool === 2 && get().brush && e.buttons === 1 && mouseButton !== 2)
    ) {
      let i = board.point(e.clientX, e.clientY);
      if (i !== last) {
        if (!get().path.length) select(last);
        select(i, true);
        last = i;
      }
    } else if (
      e.pointerType !== "mouse" ||
      (mouseButton === 0 && e.buttons === 1)
    ) {
      board.pan(dx, dy);
    }
  };
  el.onpointerup = (e) => {
    const down = p.get(e.pointerId);
    if (
      down &&
      !moved &&
      !multi &&
      p.size === 1 &&
      Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) <
        (e.pointerType === "mouse" ? 4 : 9)
    ) {
      // Right-clicking never selects, edits, paints or starts construction.
      if (e.pointerType === "mouse" && (mouseButton !== 0 || e.button !== 0)) {
        release(e);
        return;
      }
      mapClick(e.clientX, e.clientY, e.pointerType !== "mouse", e.pointerType === "mouse" ? last : undefined, down.clientX, down.clientY);
    }
    release(e);
  };
  const cancel = (e: PointerEvent) => {
    if (p.has(e.pointerId)) {
      moved = true;
      release(e);
    }
  };
  el.onpointercancel = cancel;
  el.onlostpointercapture = cancel;
  el.oncontextmenu = (e) => e.preventDefault();
  el.onwheel = (e) => {
    e.preventDefault();
    if (!get().home)
      board.zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
  };
  window.onkeydown = (e) => {
    if (
      get().home ||
      get().modal ||
      get().pending ||
      e.target instanceof HTMLInputElement
    )
      return;
    if (e.key === "Escape") tool(0);
    if (e.key === " ") speed(get().speed ? 0 : 1);
    if (e.key === "z") undo(e.shiftKey);
    if (e.key === "r") tool(1);
    if (e.key === "i") tool(4);
  };
  setInterval(() => {
    if (!get().home) worker.postMessage({ save: true });
  }, 10000);
  document.onvisibilitychange = () => {
    if (!get().home)
      worker.postMessage({
        save: true,
        speed: document.hidden || get().modal ? 0 : get().speed,
      });
  };
}
function speed(speed: number) {
  set({ speed });
  worker.postMessage({ speed });
}
function Menu() {
  let { settings: s, seed } = use();
  return (
    <>
      <div className="top">
        <button title="Sonido" onClick={() => settings({ sound: !s.sound })}>
          {s.sound ? <Volume2 /> : <VolumeX />}
        </button>
        <button title="Ajustes" onClick={() => modal("settings")}>
          <Settings />
        </button>
      </div>
      <main>
        <div className="brand">
          <img src="/mark.svg" />
          Hex<span>Way</span>
        </div>
        <p className="subtitle">Simulador regional de tráfico</p>
        {[
          [Trophy, "Nuevo desafío", "challenge"],
          [Infinite, "Modo libre", "free"],
          [Play, "Continuar partida", "load"],
        ].map(([Icon, label, key]: any, i) => (
          <button
            key={key}
            className={"menu m" + i}
            onClick={() => {
              if (i < 2) set({ free: i === 1, seed: 0 });
              modal(key);
            }}
          >
            <Icon />
            {label}
            <ChevronRight />
          </button>
        ))}
        <button className="settings" onClick={() => modal("settings")}>
          <Settings size={19} />
          Ajustes
        </button>
      </main>
      <button className="region" onClick={() => demo(seed === 0 ? 73 : 0)}>
        <MapIcon size={18} />
        {seed === 0 ? "Valle Esmeralda" : "Sierra Norte"}
        <Shuffle size={17} />
      </button>
    </>
  );
}
function Dialog() {
  let { modal: m, seed, n, settings: s, free, demand, scenario } = use();
  if (!m) return null;
  if (m === "city")
    return (
      <CityModal
        city={get().selectedCity}
        w={board.w}
        net={board.net}
        s={get().state}
        live={get().cityActive}
        close={() => modal()}
        focus={(i) => {
          focus(i);
          modal();
        }}
      />
    );
  let config = m === "settings",
    load = m === "load",
    lost = m === "lost";
  return (
    <div className="shade">
      <section className="dialog">
        <header>
          {config
            ? "Ajustes"
            : load
              ? "Continuar partida"
              : lost
                ? "Fin de la partida"
                : free
                  ? "Modo libre"
                  : "Nuevo desafío"}
          {!lost && (
            <button onClick={() => modal()}>
              <X />
            </button>
          )}
        </header>
        {lost ? (
          <>
            <p>La región no se recuperó tras {cfg.grace} semanas.</p>
            <button onClick={() => demo()}>Volver al menú</button>
          </>
        ) : config ? (
          <>
            {[
              ["sound", "Sonido"],
              ["grid", "Cuadrícula"],
              ["animate", "Interpolar movimiento"],
            ].map(([k, l]) => (
              <label key={k}>
                {l}
                <input
                  type="checkbox"
                  checked={s[k]}
                  onChange={() => settings({ [k]: !s[k] })}
                />
              </label>
            ))}
            <label>
              Detalle alto
              <input
                type="checkbox"
                checked={s.quality === 2}
                onChange={() => settings({ quality: 3 - s.quality })}
              />
            </label>
            <p><small>{analyticsPrivacy}</small></p>
            <details className="gamepad-settings">
              <summary>Controles de mando</summary>
              <p>Steam Deck / Xbox · Usa la plantilla de mando de Steam Input. El trackpad puede funcionar como ratón.</p>
              <label>Sensibilidad ×{Number(s.gamepadSensitivity).toFixed(1)}
                <input type="range" min=".5" max="2" step=".1" value={s.gamepadSensitivity}
                  onChange={e => settings({ gamepadSensitivity: +e.target.value })} />
              </label>
              <label>Zona muerta {Math.round(s.gamepadDeadzone * 100)}%
                <input type="range" min=".05" max=".4" step=".01" value={s.gamepadDeadzone}
                  onChange={e => settings({ gamepadDeadzone: +e.target.value })} />
              </label>
              <label>Invertir cámara horizontal
                <input type="checkbox" checked={s.gamepadInvertX} onChange={() => settings({ gamepadInvertX: !s.gamepadInvertX })} />
              </label>
              <label>Invertir cámara vertical
                <input type="checkbox" checked={s.gamepadInvertY} onChange={() => settings({ gamepadInvertY: !s.gamepadInvertY })} />
              </label>
              <small>Stick izquierdo: mapa · derecho: cursor · A: seleccionar · B: volver · X: construcción · Y: inspección · L3: centrar · R3: cuadrícula · Select: velocidad · Start: ajustes/pausa.</small>
            </details>
            {!get().home && (
              <Environment o={get().state.ops} free={free} send={send} />
            )}
            {!get().home && free && (
              <label>
                Demanda ×{demand}
                <input
                  type="range"
                  min="0"
                  max="10"
                  step=".5"
                  value={demand}
                  onChange={(e) => {
                    let demand = +e.target.value;
                    set({ demand });
                    worker.postMessage({ demand });
                  }}
                />
              </label>
            )}
          </>
        ) : load ? (
          <SavedGames resume={a=>{
            const w = generate(a.seed, a.n, a.cities.some(c=>c.capital));
            w.cities = a.cities;
            run(w, a.net, false, a);
          }} />
        ) : (
          <>
            <p>
              {free
                ? "Construye sin límite de presupuesto y ajusta la demanda."
                : `Conecta ciudades con ${fmt(Math.round(mapBudget(n) * (scenario === 3 ? 0.65 : scenario === 1 ? 0.85 : 1)))} monedas. Cumple metas semanales y evita tres semanas consecutivas en crisis.`}
            </p>
            {!free && (
              <>
                <b>Escenario</b>
                <div className="scenario-grid">
                  {scenarioNames.map((name, k) => (
                    <button
                      key={name}
                      className={scenario === k ? "active" : ""}
                      onClick={() => set({ scenario: k })}
                    >
                      <strong>{name}</strong>
                      <small>{scenarioDescriptions[k]}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
            <b>Tamaño de la región</b>
            <div className="scenario-grid">
              {mapPresets.map((p) => (
                <button
                  key={p.n}
                  data-map-size={p.n}
                  className={n === p.n ? "active" : ""}
                  onClick={() => set({ n: p.n })}
                >
                  <strong>{p.label}</strong>
                  <small>
                    {p.n} × {p.n} ·{" "}
                    {(p.spacing * cfg.km).toLocaleString("es-ES", {
                      maximumFractionDigits: 1,
                    })}{" "}
                    km mín.
                  </small>
                </button>
              ))}
            </div>
            <label>
              Semilla
              <input
                type="number"
                value={seed}
                onChange={(e) =>
                  set({ seed: Math.abs(Math.trunc(+e.target.value)) % 1000000 })
                }
              />
              <button
                onClick={() => set({ seed: Math.floor(Math.random() * 99999) })}
              >
                <Shuffle />
              </button>
            </label>
            <button
              className="menu m0"
              onClick={() =>
                run(
                  generate(seed, n, true),
                  {},
                  false,
                  undefined,
                  free ? 0 : scenario,
                )
              }
            >
              Comenzar partida
              <ArrowRight />
            </button>
          </>
        )}
      </section>
    </div>
  );
}
function Roads() {
  let { road, cheap, path, free, state, touchInput, gamepadInput } = use(),
    w = board.w,
    b = build(w, board.net, path, road, !cheap);
  const [profile, profileIndex] = useState(0);
  const profiles = [
    [1, 1],
    [2, 1],
    [1, 2],
    [2, 2],
  ];
  const [outbound, inbound] = profiles[profile];
  if ([2, 19, 22].includes(road) && profile && path.length > 1) {
    const plan = updatePair(
      b.next,
      path.slice(1).map((j, k) => [path[k], j]).filter(([i,j])=>b.next[i]?.some(e=>e.to===j && e.type===road)),
      { lanes: outbound, rev: false, passing: true },
      { lanes: inbound, rev: false, passing: true },
    );
    b.next = plan.next;
    b.total += plan.total;
  }
  const category = structureCatalog.includes(road) ? 1 : 0;
  const [size, resize] = useState(1),
    [count, resizeLanes] = useState(1),
    circle = ring(board.net, path[0], count, size, false, w);
  const works =
    path.length > 1
      ? constructionPlan(
          board.net,
          b.next,
          path.flatMap((i) => [i, i + layer, i + 2 * layer]),
        )
      : undefined;
  const canBuild = (cost: number) => !b.error && (free || state.cash >= cost);
  const confirmRoad = () => { if (b.error) return notify(b.error); change(b.next, b.total); };
  const circleIssue = circle.error || problem(circle.next) || urbanConstructionProblem(w, board.net, circle.next);
  const canBuildCircle = !circleIssue && (free || state.cash >= circle.total);
  const confirmCircle = () => { if (circleIssue) return notify(circleIssue); change(circle.next, circle.total); };
  return (
    <>
      <section className="roads">
        <header>
          {names[road]}
          {[2, 19, 22].includes(road) && (
            <button
              title="Cambiar carriles por sentido"
              className="profile"
              onClick={() => profileIndex((profile + 1) % profiles.length)}
            >
              {outbound}+{inbound}
            </button>
          )}
          {isMotorway(road) && <small>2+2 · Acceso por enlace</small>}
          <button onClick={() => tool(0)}>
            <X />
          </button>
        </header>
        <div className="categories">
          <button
            className={category === 0 ? "chosen" : ""}
            onClick={() => set({ road: 20, path: [] })}
          >
            Carreteras
          </button>
          <button
            className={category === 1 ? "chosen" : ""}
            onClick={() => set({ road: 8, path: [] })}
          >
            Estructuras
          </button>
          <button
            disabled={!free && state.region.tier < 1}
            onClick={() => tool(7)}
          >
            Predefinidas
          </button>
        </div>
        <div
          className="cards"
          onWheel={(e) => (e.currentTarget.scrollLeft += e.deltaY)}
        >
          {(category === 0 ? roadCatalog : structureCatalog).map((i) => {
            const l = names[i];
            return (
              <button
                key={l}
                className={road === i ? "active" : ""}
                disabled={
                  !free &&
                  (([6, 15, 24].includes(i) && state.region.tier < 1) ||
                    ([12, 13].includes(i) && state.region.tier < 2))
                }
                onClick={() =>
                  set({
                    road: i,
                    path:
                      i === 14 || road === 14
                        ? []
                        : cheap && path.length > 1
                          ? plan(w, path[0], path.at(-1)!, i, true, board.net)
                          : path,
                  })
                }
              >
                {i === 14 ? (
                  <CirclePreview diameter={size} lanes={count} />
                ) : (
                  <svg width="66" height="27" viewBox="0 0 66 27">
                    <path
                      d="M0 22Q29 22 33 14T66 6"
                      stroke={
                        ruralSurface(i) ??
                        (i === 9 ? "#0c9d6c" : i === 8 ? "#dca574" : "#44586b")
                      }
                      strokeWidth={8 + 3 * cfg.lanes[i]}
                      fill="none"
                    />
                    {i === 25 && [12,26,40,54].map((x,k)=><path key={x} d={"M"+x+" "+(22-k*4-5)+"v10"} stroke="#8f594b" strokeWidth="1.5" />)}
                    {i !== 20 && i !== 25 && (
                      <path
                        d="M0 22Q29 22 33 14T66 6"
                        stroke="#fff"
                        strokeWidth="1.5"
                        strokeDasharray="5 4"
                        fill="none"
                      />
                    )}
                  </svg>
                )}
                {l}
                <small>
                  {cfg.price[i]} / {i === 14 ? "nodo" : "hex"}
                </small>
              </button>
            );
          })}
        </div>
        {![8, 9, 14].includes(road) && (
          <small>
            {cfg.speed[road]} km/h · Seguridad{" "}
            {roadSafetyGrade(road).toLowerCase()} con poco tráfico · Capacidad{" "}
            {roadProfile(road).daily} veh/día por carril ·{" "}
            {road === 20
              ? "Construcción inmediata en tierra firme"
              : "Obra según longitud y terreno"}
            {[17, 18, 23].includes(road) && " · Conecta accesos locales"}
            <br />
            {roadProfile(road).description}
          </small>
        )}
        <small className="urban-rule">Zona urbana: Urbana y Peatonal (30 km/h), también rotondas en cruces compatibles. Las conexiones interurbanas pasan a Urbana al entrar.</small>
        {!!b.urbanCount && <small className="urban-rule">{b.urbanCount} tramos de tipo Urbana (incluido en el coste).</small>}
        {road !== 14 && b.error && <small className="danger">{b.error}</small>}
        {!free && state.region.tier < 2 && (
          <small>
            Desbloqueos:{" "}
            {state.region.tier === 0
              ? "autovías y enlaces tras el primer objetivo"
              : "túneles y vías elevadas tras el segundo objetivo"}
          </small>
        )}
        {road === 14 ? (
          <div className="row">
            <button onClick={() => resizeLanes(3 - count)}>
              {count} carril{count > 1 ? "es" : ""}
            </button>
            <button onClick={() => resize(3 - size)}>
              {size === 1 ? "Compacta" : "Grande"}
            </button>
            {!path.length ? (
              <small>
                {gamepadInput ? "A · elige un cruce" : touchInput
                  ? "Toca un cruce"
                  : "Botón izquierdo: elige un cruce"}
              </small>
            ) : circleIssue ? (
              <small>{circleIssue}</small>
            ) : (
              <button
                className="active"
                disabled={!canBuildCircle}
                onClick={confirmCircle}
              >
                Crear · {circle.total}
              </button>
            )}
          </div>
        ) : (
          <div className="row">
            <button
              onClick={() =>
                set({
                  cheap: !cheap,
                  path:
                    path.length > 1
                      ? plan(w, path[0], path.at(-1)!, road, !cheap, board.net)
                      : path,
                })
              }
            >
              {cheap ? "Menor coste" : "Directa"}
            </button>
            {path.length > 1 ? (
              <>
                <small>
                  {((path.length - 1) * cfg.km).toFixed(1)} km · Viaje{" "}
                  {Math.round(b.time)} s · Obra {works?.duration || "inmediata"}
                  {works?.duration ? " s" : ""}
                  <br />
                  {upkeep(b.next) - upkeep(board.net)} / semana ·{" "}
                  {road === 1 || road === 15 ? "1 sentido" : "2 sentidos"}
                </small>
                <button onClick={() => set({ path: [] })}>
                  <X />
                </button>
                <button
                  className="active"
                  disabled={!canBuild(b.total)}
                  onClick={confirmRoad}
                >
                  <Check />
                  {fmt(b.total)}
                </button>
              </>
            ) : (
              <small>
                {gamepadInput ? (path.length ? "A · marca destino" : "A · marca inicio y destino") : touchInput
                  ? path.length
                    ? "Toca el destino"
                    : "Toca inicio y destino · arrastra para mover el mapa"
                  : path.length
                    ? "Botón izquierdo: destino · derecho: mover mapa"
                    : "Botón izquierdo: construir · derecho: mover mapa"}
              </small>
            )}
          </div>
        )}
      </section>
      {road === 14 && path.length > 0 && !circleIssue ? (
        <BuildBubble
          board={board}
          anchor={path[0]}
          title="Rotonda"
          cost={circle.total}
          works={constructionPlan(board.net, circle.next)}
          canBuild={canBuildCircle}
          cancel={() => set({ path: [] })}
          confirm={confirmCircle}
        />
      ) : road !== 14 && path.length > 1 && !b.error ? (
        <BuildBubble
          board={board}
          anchor={path[Math.floor(path.length / 2)]}
          title={names[road] + (board.previewX !== undefined ? " · Recta vertical" : "") + (b.urbanCount ? " · " + b.urbanCount + " tramos urbanos" : "")}
          cost={b.total}
          length={(path.length - 1) * cfg.km}
          speed={b.urbanCount ? undefined : cfg.speed[road]}
          works={works}
          canBuild={canBuild(b.total)}
          cancel={() => set({ path: [] })}
          confirm={confirmRoad}
        />
      ) : null}
    </>
  );
}
function Inspector() {
  let { cell, level, index, tool: t } = use(),
    i = cell + level * layer,
    net = board.net,
    edges = net[i] ?? [],
    e = edges[index],
    town = board.w.cities.find((a) => a.i === cell),
    facility = get().state.region.facilities.find((f) => f.i === cell);
  let [all, batch] = useState(false);
  const roadWear=e?Math.max(get().state.ops.stats[i+"-"+e.to]?.wear??0,
    get().state.ops.stats[e.to+"-"+i]?.wear??0):0;
  const repairPending=e&&get().state.ops.incidents.some(a=>pair(a.i,a.j)===pair(i,e.to));
  const activeIncident=e&&get().state.ops.incidents.find(a=>a.kind!==2&&pair(a.i,a.j)===pair(i,e.to));
  function patch(p: Partial<Rules>) {
    let next = { ...net },
      price = 0;
    if (p.type !== undefined && p.type !== e.type)
      return notify("Sustituye el tipo desde Carreteras.");
    if (p.overpass) p.raised = false;
    if (p.raised) {
      p.cross = true;
      p.overpass = false;
    }
    if (p.cross === false) p.raised = false;
    if (p.sidewalk !== undefined && e.type !== 8)
      p.mask = p.sidewalk ? e.mask | 32 : e.mask & ~32;
    next[i] = edges.map((a) => {
      let shared =
        p.auto !== undefined || p.green !== undefined || p.red !== undefined;
      if (!all && a !== e && !shared) return a;

      let b = {
          ...a,
          ...(!all && a !== e && shared
            ? {
                auto: p.auto ?? a.auto,
                green: p.green ?? a.green,
                red: p.red ?? a.red,
              }
            : p),
        },
        cost =
          (b.cross && !a.cross ? cfg.walk : 0) +
          (b.rule === 3 && a.rule !== 3 ? cfg.signal : 0) +
          Math.max(0, b.lanes - a.lanes) * cfg.extra +
          (!a.toll && b.toll ? 80 : 0) +
          (!a.bump && b.bump ? cfg.bumpCost : 0) +
          (!a.radar && b.radar ? cfg.radarCost : 0) +
          (!a.raised && b.raised ? cfg.raisedCost : 0) +
          (!a.school && b.school ? cfg.schoolCost : 0);
      price += cost;
      b.paid += cost;
      return b;
    });
    preview(next, price);
  }
  let refund = Math.floor(
    cfg.refund *
      edges.reduce(
        (s, a) => s + a.paid + (net[a.to]?.find((f) => f.to === i)?.paid ?? 0),
        0,
      ),
  );
  return (
    <section className="inspector">
      <header>
        {facility?.name ?? town?.name ?? terrain[board.w.t[cell]]} · {col(cell)}
        , {Y(cell)}
        <button onClick={() => set({ cell: -1 })}>
          <X />
        </button>
      </header>
      {activeIncident && <IncidentPanel ev={activeIncident} net={net} o={get().state.ops} time={get().state.time} cash={get().state.cash} free={game.free} send={send}/>}
      {facility && (
        <FacilityCard
          f={facility}
          w={board.w}
          connect={() => {
            tool(1);
            set({ road: 19, path: [facility.i] });
          }}
          focus={focus}
        />
      )}
      {town && (
        <CityCard
          i={town.i}
          w={board.w}
          net={net}
          s={get().state}
          focus={focus}
        />
      )}
      {town && (
        <button className="destination" onClick={() => openCity(town.i)}>
          Ver estadísticas de {town.name} <ChartColumn size={16} />
        </button>
      )}
      {town && (
        <p>
          {
            [
              "Residencial",
              "Comercial",
              "Industrial",
              "Educación y salud",
              "Logística",
            ][town.type]
          }{" "}
          · {fmt(town.pop)} hab.
        </p>
      )}
      <RoadOptions
        key={i + "-" + (e?.to ?? "ciudad")}
        w={board.w}
        net={net}
        i={i}
        e={e}
        preview={preview}
      />
      <div className="row">
        {["Superficie", "Túnel", "Elevada"].map(
          (l, k) =>
            net[cell + layer * k] && (
              <button
                key={l}
                className={level === k ? "active" : ""}
                onClick={() => set({ level: k, index: 0 })}
              >
                {l}
              </button>
            ),
        )}
      </div>
      {!e ? (
        <button
          onClick={() => {
            tool(1);
            if (urbanTiles(board.w).has(cell)) set({road:2});
            select(cell);
          }}
        >
          Iniciar carretera aquí
        </button>
      ) : t === 3 ? (
        <button
          className="danger"
          onClick={() => {
            let next = { ...net };
            delete next[i];
            for (let a of edges) {
              next[a.to] = net[a.to].filter((f) => f.to !== i);
              if (!next[a.to].length) delete next[a.to];
            }
            change(next, -refund);
            set({ cell: -1 });
          }}
        >
          Demoler · recuperar {refund}
        </button>
      ) : (
        <>
          <div className="diagram">
            <svg width="144" height="144">
              <polygon
                points="72,8 127,40 127,104 72,136 17,104 17,40"
                fill="#d5efbe"
              />
              {edges.map((a, k) => {
                let r = (side(i, a.to) * Math.PI) / 3;
                return (
                  <path
                    key={k}
                    onClick={() => set({ index: k })}
                    d={"M72 72l" + Math.cos(r) * 53 + " " + Math.sin(r) * 53}
                    stroke={k === index ? "#109965" : "#48596a"}
                    strokeWidth="19"
                    strokeLinecap="round"
                    cursor="pointer"
                  />
                );
              })}
            </svg>
            <div>
              {names[e.type]}
              {e.aux === 1
                ? " · Incorporación"
                : e.aux === -1
                  ? " · Salida"
                  : ""}
              <br />
              Salida {["E", "SE", "SO", "O", "NO", "NE"][side(i, e.to)]}
              <br />
              <button
                onClick={() =>
                  set({
                    cell: e.to % layer,
                    level: Math.floor(e.to / layer),
                    index: net[e.to].findIndex((a) => a.to === i),
                  })
                }
              >
                Ver entrada
              </button>
            </div>
          </div>
          {edges.length>1 && <div className="row wrap road-exit-buttons" aria-label="Elegir salida">
            {edges.map((arm,k)=><button key={arm.to} className={k===index?"active":""}
              aria-pressed={k===index} aria-label={"Salida "+["E","SE","SO","O","NO","NE"][side(i,arm.to)]+" "+names[arm.type]}
              onClick={()=>set({index:k})}>{["E","SE","SO","O","NO","NE"][side(i,arm.to)]}{get().state.ops.manualClosures[pair(i,arm.to)]?" ⛔":""}</button>)}
          </div>}
          <button type="button" className={get().state.ops.manualClosures[pair(i,e.to)] ? "active closure-action" : "closure-action"}
            aria-pressed={!!get().state.ops.manualClosures[pair(i,e.to)]}
            onClick={()=>send({action:"roadClosure",i,j:e.to,value:Number(!get().state.ops.manualClosures[pair(i,e.to)])})}>
            <TrafficCone size={18}/>{get().state.ops.manualClosures[pair(i,e.to)] ? "Reabrir carretera" : "Cortar carretera"}
          </button>
          <small>{get().state.ops.manualClosures[pair(i,e.to)] ? "Corte activo · cerrado hasta reabrir" : "Cierre temporal en ambos sentidos, sin demoler la vía."}</small>
          <div className="quick-metrics">
            <span>
              <small>Velocidad</small>
              <b>{e.speed} km/h</b>
            </span>
            <span>
              <small>Flujo hoy</small>
              <b>{get().state.ops.stats[i + "-" + e.to]?.flow ?? 0}</b>
            </span>
            <span>
              <small>Desgaste</small>
              <b>
                {Math.round(roadWear)}%
              </b>
            </span>
          </div>
          {e.type!==8 && e.type!==9 && <div className="road-condition">
            <div className="row"><strong>Estado del firme</strong>
              <b className={roadWear>=cfg.repairAt?"danger":roadWear>=30?"status-warn":"status-ok"}>{Math.round(100-roadWear)}% · {roadWear>=cfg.repairAt?"Crítico":roadWear>=30?"Desgastado":"Bueno"}</b></div>
            <progress aria-label="Conservación del firme" max={100} value={100-roadWear}/>
            <small>{roadWear>0?("Velocidad hasta −"+Math.round((1-wearSpeedFactor(roadWear))*100)+"% · mayor riesgo de accidente."):"Los vehículos deterioran el firme; un camión desgasta cuatro veces más que un coche."}</small>
            <button type="button" className="closure-action" disabled={!!repairPending||roadWear<0.1||(!game.free&&get().state.cash<cfg.repair*2)}
              onClick={()=>send({action:"work",i,j:e.to,value:2})}>
              <Construction size={16}/> Reparar firme · {game.free?"Sin coste":(cfg.repair*2)+" monedas"}
            </button>
            {repairPending&&<small>Hay una intervención activa en este tramo.</small>}
          </div>}
          {e.lanes > 0 && e.type !== 8 && e.type !== 9 && (
            <label>
              Peaje · {e.toll ?? 0} monedas
              <div className="row">
                {[0, 1, 2, 5].map((t) => (
                  <button
                    key={t}
                    className={(e.toll ?? 0) === t ? "active" : ""}
                    onClick={() => patch({ toll: t })}
                  >
                    {t === 0 ? "No" : t}
                  </button>
                ))}
              </div>
            </label>
          )}
          <JunctionEditor i={i} net={net} apply={preview} />
          <RoadSafety
            i={i}
            e={e}
            w={board.w}
            net={net}
            o={get().state.ops}
            apply={patch}
            preview={preview}
          />
          <Advanced
            key={i + "-" + e.to}
            i={i}
            e={e}
            net={net}
            o={get().state.ops}
            t={get().state.time}
            free={game.free}
            send={send}
            preview={preview}
            zone={() => set({ zone: [i], zmask: e.zone, delivery: e.delivery })}
          />
          <label>
            Todos los ramales
            <input type="checkbox" checked={all} onChange={() => batch(!all)} />
          </label>
          <div className="row">
            <button
              onClick={() => {
                clipboard = Object.fromEntries(
                  Object.keys(defaults(0))
                    .filter(
                      (k) =>
                        ![
                          "type",
                          "approach",
                          "aux",
                          "climb",
                          "turbo",
                          "ring",
                          "diameter",
                          "zone",
                          "rev",
                          "forward",
                          "startHour",
                          "endHour",
                          "panel",
                          "guideTo",
                          "variableLimit",
                          "guardrail",
                          "median",
                          "overpass",
                          "passing",
                          "delivery",
                        ].includes(k),
                    )
                    .map((k) => [k, e[k as keyof Rules]]),
                ) as Rules;
                notify("Configuración copiada");
              }}
            >
              Copiar
            </button>
            <button
              onClick={() =>
                clipboard ? patch(clipboard) : notify("Copia un ramal primero")
              }
            >
              Pegar
            </button>
          </div>
          {(["lanes", "speed"] as const).map((k, j) => (
            <label key={k}>
              {j ? "Límite (km/h)" : "Carriles de salida"} · {e[k]}
              <input
                type="range"
                disabled={!j && (isMotorway(e.type) || e.rev || e.type === PEDESTRIAN_STREET)}
                min={j ? 5 : e.type === 5 ? 1 : 0}
                max={
                  j
                    ? e.type === PEDESTRIAN_STREET ? 30 : 130
                    : e.type === 20 || e.type === PEDESTRIAN_STREET
                      ? 1
                      : [5, 6, 17, 18, 19, 21, 22, 23, 24].includes(e.type)
                        ? 2
                        : 4
                }
                step={j ? 5 : 1}
                value={e[k]}
                onChange={(a) => patch({ [k]: +a.target.value })}
              />
            </label>
          ))}
          {(net[i]?.length ?? 0) < 3 && (
            <div className="row">
              {["Libre", "STOP", "Ceda", "Semáforo"].map((l, k) => (
                <button
                  key={l}
                  className={e.rule === k ? "active" : ""}
                  onClick={() =>
                    patch({
                      rule: k,
                      auto: edges[0].auto,
                      green: edges[0].green,
                      red: edges[0].red,
                    })
                  }
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          {e.rule === 3 && (
            <>
              <label>
                Fases automáticas
                <input
                  type="checkbox"
                  checked={e.auto}
                  onChange={() => patch({ auto: !e.auto })}
                />
              </label>
              {!e.auto &&
                (["green", "red"] as const).map((k, j) => (
                  <label key={k}>
                    {j ? "Todo rojo" : "Verde"} {e[k]} s
                    <input
                      type="range"
                      min="1"
                      max="30"
                      value={e[k]}
                      onChange={(a) => patch({ [k]: +a.target.value })}
                    />
                  </label>
                ))}
            </>
          )}
          {(
            [
              "access",
              "parking",
              "cross",
              "bump",
              "radar",
              "barrier",
              "turn",
              "sidewalk",
            ] as const
          ).map((k, j) => (
            <label key={k}>
              {
                [
                  "Acceso local",
                  "Aparcamiento",
                  "Paso de peatones",
                  "Badén",
                  "Radar · controla excesos",
                  "Barrera de acceso",
                  "Carril de giro (2+ carriles)",
                  "Aceras",
                ][j]
              }
              <input
                type="checkbox"
                checked={e[k]}
                onChange={() => patch({ [k]: !e[k] })}
              />
            </label>
          ))}
          <b>Vehículos admitidos</b>
          <div className="row wrap">
            {vehicles
              .slice(0, e.type === 8 || e.sidewalk ? 6 : 5)
              .map((l, k) => (
                <button
                  key={l}
                  className={e.mask & (1 << k) ? "active" : ""}
                  onClick={() => patch({ mask: e.mask ^ (1 << k) })}
                >
                  {l}
                </button>
              ))}
          </div>
          <b>Primer carril exclusivo</b>
          <div className="row wrap">
            {vehicles.slice(0, 5).map((l, k) => (
              <button
                key={l}
                className={e.exclusive === k ? "active" : ""}
                onClick={() => patch({ exclusive: e.exclusive === k ? -1 : k })}
              >
                {l}
              </button>
            ))}
          </div>
          <b>Giros permitidos al entrar por este lado</b>
          <div className="row wrap">
            {edges.map((a) => {
              let k = side(i, a.to);
              return (
                <button
                  key={k}
                  className={e.ban & (1 << k) ? "" : "active"}
                  onClick={() => patch({ ban: e.ban ^ (1 << k) })}
                >
                  {a === e
                    ? "Cambio de sentido"
                    : ["E", "SE", "SO", "O", "NO", "NE"][k]}
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
function moveMinimap(el: HTMLElement, x: number, y: number) {
  const b = el.getBoundingClientRect(), n = board.w.n;
  board.x = Math.max(0, Math.min(n, n * (x - b.left) / b.width));
  board.y = Math.max(0, Math.min(n * .866, .866 * n * (y - b.top) / b.height));
  if (!get().home) board.dirty = true;
}
function Mini() {
  let { revision, state } = use(),
    w = board.w;
  let ref = React.useRef<HTMLCanvasElement>(null);
  const terrain = React.useMemo(() => miniTerrain(w), [w]);
  useEffect(() => {
    let c = ref.current!.getContext("2d")!;
    c.drawImage(terrain, 0, 0);
    c.fillStyle = "#28384a";
    Object.keys(board.net).forEach((i) => c.fillRect(col(+i), Y(+i), 2, 2));
    w.cities.forEach((a) => {
      c.fillStyle = colors[a.type];
      c.beginPath();
      c.arc(col(a.i), Y(a.i), w.n / (a.capital ? 30 : 50), 0, 7);
      c.fill();
      if(a.capital){c.strokeStyle="#ffe29a";c.lineWidth=Math.max(1,w.n/150);c.stroke();}
    });
    c.fillStyle = "#e44732";
    for (const ev of state.ops.incidents) {
      c.beginPath();
      c.arc(col(ev.i), Y(ev.i), w.n / 34, 0, 7);
      c.fill();
    }
  }, [revision, w, terrain, state.ops.incidents.map((a) => a.id).join()]);
  return (
    <canvas
      className="mini"
      width={w.n}
      height={w.n}
      ref={ref}
      onClick={(e) => moveMinimap(e.currentTarget, e.clientX, e.clientY)}
    />
  );
}
function Zone() {
  const { zone, zmask, delivery } = use();
  let net = { ...board.net },
    cost = 0;
  for (const i of zone) {
    cost += cfg.zone;
    net[i] = net[i].map((e, k) => ({
      ...e,
      zone: zmask,
      delivery,
      paid: e.paid + (k ? 0 : cfg.zone),
    }));
  }
  return (
    <section className="roads">
      <header>
        Zona · {zone.length} hexágonos
        <button onClick={() => set({ zone: [] })}>
          <X />
        </button>
      </header>
      <small>
        Toca las vías para añadir o quitar hexágonos. Emergencias siempre
        autorizadas.
      </small>
      <div className="row wrap">
        {["Sin límite", "Bajas emisiones", "Sin pesados"].map((l, k) => (
          <button key={l} onClick={() => set({ zmask: [63, 56, 59][k] })}>
            {l}
          </button>
        ))}
      </div>
      <div className="row wrap">
        {vehicles.map((l, k) => (
          <button
            key={l}
            className={zmask & (1 << k) ? "active" : ""}
            onClick={() => set({ zmask: zmask ^ (1 << k) })}
          >
            {l}
          </button>
        ))}
      </div>
      <label>
        Permitir repartos
        <input
          type="checkbox"
          checked={delivery}
          onChange={() => set({ delivery: !delivery })}
        />
      </label>
      <button
        className="active"
        onClick={() => {
          if (!game.free && get().state.cash < cost)
            return notify("Presupuesto insuficiente");
          change(net, cost);
          set({ zone: [] });
        }}
      >
        Aplicar · {cost}
      </button>
    </section>
  );
}
function Game() {
  let { state: s, tool: t, cell, speed: v, free, mode, brush, trip } = use(),
    [fold, toggle] = useState(false),
    w = board.w,
    maint = upkeep(board.net),
    pop = w.cities.reduce((n, a) => n + a.pop, 0);
  const common = {
    net: board.net,
    budget: free ? Infinity : s.cash,
    commit: change,
    close: () => tool(0),
    paint: (p: Preview | null) => {
      board.preview = p;
      board.overlay = true;
    },
  };
  return (
    <>
      <div className="hud">
        <button title="Guardar y salir" onClick={() => leave()}>
          <House />
        </button>
        <span>
          <Coins />
          {free ? "∞" : fmt(s.cash)}
        </span>
        <span>
          <CalendarDays />S{s.week} · {clock(s.time)}
        </span>
        <span>
          <Users />
          {fmt(pop)}
        </span>
        <span>{s.done} viajes</span>
        <div className="row">
          {[0, 1, 2, 4].map((a) => (
            <button
              key={a}
              className={a === v ? "active" : ""}
              onClick={() => speed(a)}
            >
              {a ? a + "×" : <Pause />}
            </button>
          ))}
        </div>
        <button title="Ajustes" onClick={() => modal("settings")}>
          <Settings />
        </button>
      </div>
      {!free && (
        <section className="goal">
          <button onClick={() => toggle(!fold)}>
            <Target />
            Semana {s.week} · {objective(s).value} / {s.target}
          </button>
          {!fold && (
            <>
              <progress max={s.target} value={objective(s).value} />
              <small>
                {s.wins === s.week
                  ? "Subvención recibida"
                  : objective(s).label + " · +1.500"}
                {s.bad ? " · Crisis " + s.bad + "/3" : ""}
              </small>
              <details className="bonuses">
                <summary>Retos opcionales · +{cfg.bonus}</summary>
                {bonusNames.map((name, k) => (
                  <small
                    key={k}
                    className={s.ops.goals.won.includes(k) ? "won" : ""}
                  >
                    {name}
                    {[2, 6].includes(k) ? " (5)" : ""}
                  </small>
                ))}
              </details>
            </>
          )}
        </section>
      )}
      <div className="alerts">
        {s.region.event && (
          <button
            className="event-alert"
            onClick={() => {
              tool(4);
              focus(s.region.event!.city);
              set({ cell: s.region.event!.city });
            }}
          >
            <MapPin size={15} />
            {s.region.event.label}
          </button>
        )}
        {s.region.facilities
          .filter((f) => !f.connected)
          .slice(0, 3)
          .map((f) => (
            <button
              className="facility-alert"
              key={f.i}
              onClick={() => {
                tool(4);
                focus(f.i);
                set({ cell: f.i });
              }}
            >
              <Fuel size={15} />
              {facilityNames[f.kind]}
            </button>
          ))}
        {Object.keys(s.ops.stats)
          .filter((k) => s.ops.stats[k].queue >= 5)
          .sort((a,b)=>s.ops.stats[b].queue-s.ops.stats[a].queue)
          .slice(0, 1)
          .map((k) => (
            <button
              key={k}
              onClick={() => {
                const [i, j] = k.split("-").map(Number);
                tool(4);
                focus(i);
                set({
                  cell: i % layer,
                  level: Math.floor(i / layer),
                  index: Math.max(
                    0,
                    board.net[i]?.findIndex((e) => e.to === j) ?? 0,
                  ),
                });
              }}
            >
              Atasco · {s.ops.stats[k].queue} vehículos
            </button>
          ))}
        {!!s.ops.weather && (
          <span>
            {s.ops.weather === 1 ? "Lluvia" : "Niebla"}{" "}
            {s.ops.until ? Math.ceil(s.ops.until - s.time) + " s" : ""}
          </span>
        )}
        {!!Object.keys(s.ops.manualClosures).length && <button className="closure-alert" onClick={()=>{
          const [i,j]=Object.keys(s.ops.manualClosures)[0].split("-").map(Number);
          tool(4); focus(i);
          set({cell:i%layer,level:Math.floor(i/layer),index:Math.max(0,board.net[i]?.findIndex(e=>e.to===j)??0)});
        }}><TrafficCone size={15}/> Cortes · {Object.keys(s.ops.manualClosures).length}</button>}
        {workNotices(s.ops.incidents).map(({ event: ev, links }) => (
          <button
            key={ev.id}
            onClick={() => {
              tool(4);
              [board.x, board.y] = xy(ev.i);
              board.dirty = true;
              set({
                cell: ev.i % layer,
                level: Math.floor(ev.i / layer),
                index: Math.max(
                  0,
                  board.net[ev.i]?.findIndex((a) => a.to === ev.j) ?? 0,
                ),
              });
            }}
          >
            {ev.project !== undefined
              ? `Obra · ${links} tramo${links === 1 ? "" : "s"}`
              : ev.kind!==2 ? titles[ev.kind]+" · Gestionar" : titles[ev.kind]}{" "}
            ·{" "}
            {Math.max(
              0,
              Math.ceil((ev.start > s.time ? ev.start : ev.end) - s.time),
            )}{" "}
            s{ev.start > s.time ? " para iniciar" : ""}
            {ev.loss ? " · −" + ev.loss : ""}
          </button>
        ))}
      </div>
      <div className="zoom">
        <button onClick={() => board.zoom(1.3)}>
          <Plus />
        </button>
        <button onClick={() => board.zoom(1 / 1.3)}>
          <Minus />
        </button>
        <Mini />
      </div>
      <div className="dock">
        {[
          Hand,
          Construction,
          TrafficCone,
          Trash2,
          Search,
          ChartColumn,
          Undo2,
          Redo2,
          Waypoints,
        ].map((Icon, k) => (
          <button
            key={k}
            title={
              [
                "Navegar",
                "Carreteras",
                "Señales",
                "Demoler",
                "Inspector",
                "Estadísticas",
                "Deshacer",
                "Rehacer",
                "Editar tramos",
              ][k]
            }
            className={
              (
                k === 8
                  ? t === 6
                  : k === 1
                    ? t === 1 || t === 7
                    : k < 6 && t === k
              )
                ? "active"
                : ""
            }
            onClick={() =>
              k === 8
                ? tool(t === 6 ? 0 : 6)
                : k > 5
                  ? undo(k === 7)
                  : tool(t === k ? 0 : k)
            }
          >
            <Icon />
            <small>
              {
                [
                  "Mapa",
                  "Construir",
                  "Señales",
                  "Demoler",
                  "Inspección",
                  "Datos",
                  "Deshacer",
                  "Rehacer",
                  "Tramos",
                ][k]
              }
            </small>
          </button>
        ))}
      </div>
      {trip && t === 0 ? (
        <TripCard
          trip={trip}
          w={w}
          r={s.region}
          close={() => {
            worker.postMessage({ inspect: -1 });
            set({ trip: null });
            board.tripRoute = [];
          }}
          focus={focus}
        />
      ) : t === 7 ? (
        <Catalog
          {...common}
          w={w}
          center={get().center}
          params={get().params}
          setParams={(params) => set({ params, pending: null })}
          selectRoads={(road) => {
            tool(1);
            set({ road, path: [] });
          }}
          commit={(n, c) => {
            preview(n, c, get().center, "Enlace de autovía");
          }}
        />
      ) : t === 6 ? (
        <Batch
          {...common}
          w={w}
          ops={s.ops}
          s={get().batch}
          set={(batch) => set({ batch })}
          work={(links, later) =>
            worker.postMessage({ work: links, later, save: true })
          }
          closure={(links, closed)=>send({action:"roadClosure",links,value:Number(closed)})}
        />
      ) : get().zone.length ? (
        <Zone />
      ) : t === 1 ? (
        <Roads />
      ) : t === 5 ? (
        <section className="inspector">
          <header>
            Región
            <button onClick={() => tool(0)}>
              <X />
            </button>
          </header>
          <IncidentCenter w={w} net={board.net} o={s.ops} time={s.time} cash={s.cash} free={free} send={send}
            focus={(i,j)=>{tool(4);focus(i);set({cell:i%layer,level:Math.floor(i/layer),index:Math.max(0,board.net[i]?.findIndex(e=>e.to===j)??0)});}}
            riskMap={()=>{set({mode:14});board.mode=14;board.overlay=true;}}
            queueMap={()=>{set({mode:4});board.mode=4;board.overlay=true;}}/>
          <CityDirectory w={w} open={openCity} />
          <SafetyStats o={s.ops} free={free} />
          <RegionStats
            s={s}
            w={w}
            free={free}
            capture={() => send({ action: "compare", value: 0 })}
            focusFacility={(i) => {
              tool(4);
              focus(i);
              set({ cell: i });
            }}
          />
          {Object.entries({
            Puntuación: score(s, w),
            "Viajes completados": s.done,
            "Sin atender": s.miss,
            "Duración media (s)": s.seconds / (s.done || 1),
            "Vehículos activos": board.cars.length,
            Ingresos: s.earned,
            Gastos: s.spent,
            "Mantenimiento semanal": maint,
            "Asistencia semanal": (s.ops.assistanceTeams??0)*cfg.assistanceWeekly,
            "Previsión semanal":
              cfg.income + 50 * s.served.length + cfg.fare * s.weekly - maint - (s.ops.assistanceTeams??0)*cfg.assistanceWeekly,
          }).map(([l, a]) => (
            <label key={l}>
              {l}
              <b>{fmt(a)}</b>
            </label>
          ))}
          <b>Filtrar por vía</b>
          <div className="row wrap">
            {[
              -1,
              ...new Set(
                Object.values(board.net).flatMap((es) => es.map((e) => e.type)),
              ),
            ].map((k) => (
              <button
                key={k}
                className={get().filter === k ? "active" : ""}
                onClick={() => {
                  board.filter = k;
                  set({ filter: k });
                  board.overlay = true;
                }}
              >
                {names[k] || "Todas"}
              </button>
            ))}
          </div>
          <div className="row wrap">
            {[
              "Normal",
              "Densidad",
              "Congestión",
              "Lentitud",
              "Colas",
              "Demanda",
              "Acceso",
              "Costes",
              "Sentidos",
              "Accidentes",
              "Desgaste",
              "Zonas",
              "Límites",
              "Exceso de velocidad",
              "Riesgo vial",
            ].map((l, k) => (
              <button
                key={k}
                className={mode === k ? "active" : ""}
                onClick={() => {
                  set({ mode: k });
                  board.mode = k;
                  board.overlay = true;
                }}
              >
                {l}
              </button>
            ))}
          </div>
          {mode >= 12 && (
            <small>
              {mode === 12
                ? "Verde ≤30 · Amarillo ≤50 · Naranja ≤90 · Azul >90 km/h · Acércate para leer cifras"
                : mode === 13
                  ? "Verde <5% · amarillo 5–20% · rojo >20% · gris sin muestras"
                  : "Riesgo estimado: verde bajo · amarillo moderado · rojo alto · gris sin circulación motorizada"}
            </small>
          )}
        </section>
      ) : cell >= 0 ? (
        <Inspector />
      ) : t === 2 ? (
        <div className="hint">
          <small>
            {brush
              ? "Arrastra para pintar km/h"
              : "Selecciona un tramo o pinta un límite"}
          </small>
          <div className="row">
            {[0, 20, 30, 50, 70, 90, 120].map((a) => (
              <button
                key={a}
                className={a === brush ? "active" : ""}
                onClick={() => set({ brush: a })}
              >
                {a || "Ver"}
              </button>
            ))}
          </div>
        </div>
      ) : (
        t > 1 && <div className="hint">Selecciona un tramo de carretera</div>
      )}
    </>
  );
}
function App() {
  let a = use();
  board.zone = a.zone;
  board.path = a.path;
  board.previewX = React.useMemo(() => a.cheap ? undefined : verticalAlignment(board.w,board.net,a.path,a.road),[a.cheap,board.w,board.net,a.path,a.road]);
  board.roadType = a.road;
  board.selected =
    a.tool === 6 ? a.batch.anchor : a.tool === 7 ? a.center : a.cell;
  board.overlay = true;
  return (
    <div
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) click();
      }}
    >
      {a.home ? <Menu /> : <Game />}
      <Dialog />
      {a.pending?.anchor !== undefined && (
        <BuildBubble
          board={board}
          anchor={a.pending.anchor}
          title={a.pending.title ?? "Construcción"}
          cost={a.pending.cost}
          works={constructionPlan(board.net, a.pending.net)}
          canBuild={a.free || a.state.cash >= a.pending.cost}
          cancel={() => set({ pending: null })}
          confirm={() => {
            const p = get().pending;
            if (p) {
              change(p.net, p.cost);
              set({ pending: null, center: -1 });
            }
          }}
        />
      )}
      {a.pending && a.pending.anchor === undefined && (
        <div className="shade">
          <section className="dialog">
            <header>Confirmar modificación</header>
            <p>Inversión · {a.pending.cost} monedas</p>
            {!!constructionPlan(board.net, a.pending.net).duration && (
              <p>
                Obras · {constructionPlan(board.net, a.pending.net).duration} s
                de simulación. Desvíos automáticos durante los cierres.
              </p>
            )}
            <p>
              Cambio semanal · {upkeep(a.pending.net) - upkeep(board.net)}{" "}
              monedas
            </p>
            <div className="row">
              <button onClick={() => set({ pending: null })}>Cancelar</button>
              <button
                className="active"
                onClick={() => {
                  change(a.pending!.net, a.pending!.cost);
                  set({ pending: null });
                }}
              >
                Confirmar
              </button>
            </div>
          </section>
        </div>
      )}
      {a.msg && <div className="msg">{a.msg}</div>}
    </div>
  );
}
async function start() {
  await document.fonts.load('900 14px "Nunito Sans Variable"');
  await board.init(document.body);
  controls();
  gamepadControls();
  demo();
  settings({});
  createRoot(document.getElementById("root")!).render(<App />);
  let reloading = false;
  function applyUpdate() {
    // A paused simulation is still a live game. Only the home screen is
    // safe: "Guardar y salir" returns there after the IndexedDB transaction
    // completes; a failed write leaves the game open.
    if (!hasPwaUpdate() || reloading || !get().home || get().modal) return;
    reloading = true;
    window.location.reload();
  }
  subscribePwaUpdate(() => {
    if (!get().home) notify("Actualización lista · guarda y sal para aplicarla");
    applyUpdate();
  });
  use.subscribe(applyUpdate);
  registerPwa();
}
track("page_view");
start();
