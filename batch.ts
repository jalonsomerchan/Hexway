import { PEDESTRIAN_STREET, urbanConstructionProblem } from "./urban-zones.ts";
import type { World } from "./world.ts";
import { isMotorway } from "./config.ts";
import { cfg, names } from "./config.ts";
import { pair, problem, segment } from "./mobility.ts";
import { defaults, type Net, type Edge } from "./roads.ts";
import type { Link } from "./interchanges.ts";
export const join = (p: number[]): Link[] =>
  p.slice(1).map((b, k) => [p[k], b]);
export function paths(net: Net, start: number, end: number) {
  function bfs(blocked: string) {
    const visited = new Map<number, number>([[start, -1]]),
      queue = [start];
    for (const a of queue) {
      if (a === end) {
        const path = [a];
        while (path[0] !== start) path.unshift(visited.get(path[0])!);
        return path;
      }
      for (const e of net[a] ?? [])
        if (!visited.has(e.to) && pair(a, e.to) !== blocked) {
          visited.set(e.to, a);
          queue.push(e.to);
        }
    }
    return [];
  }
  const first = bfs("");
  if (first.length < 2) return [];
  const choices = [first],
    seen = new Set([first.join()]);
  for (const [a, b] of join(first)) {
    const path = bfs(pair(a, b));
    if (path.length && !seen.has(path.join())) {
      seen.add(path.join());
      choices.push(path);
    }
    if (choices.length === 6) break;
  }
  return choices.map(join);
}
export function combine(current: Link[], more: Link[], remove = false) {
  const index = new Map(current.map((l) => [pair(...l), l]));
  for (const l of more) {
    if (remove) index.delete(pair(...l));
    else if (!index.has(pair(...l))) index.set(pair(...l), l);
  }
  return [...index.values()];
}
export function selection() {
  return {
    mode: 0,
    remove: false,
    anchor: -1,
    links: [] as Link[],
    options: [] as Link[][],
    option: 0,
    error: "",
    level: 0,
  };
}
export type Selection = ReturnType<typeof selection>;
export function selected(s: Selection) {
  return combine(s.links, s.options[s.option] ?? [], s.remove);
}
export function choose(s: Selection, net: Net, i: number): Selection {
  const links = selected(s),
    next = { ...s, error: "", links, option: 0, options: [] as Link[][] };
  if (!net[i]) return { ...s, error: "Toca una carretera del nivel elegido." };
  if (s.mode === 2 && net[i].length <= 2) {
    const way = segment(net, i, net[i][0].to) as Link[];
    return { ...next, anchor: -1, links: combine(links, way, s.remove) };
  }
  if (s.anchor < 0 || s.anchor === i) return { ...next, anchor: i };
  if (s.mode === 1) {
    if (!net[s.anchor].some((e) => e.to === i)) return { ...next, anchor: i };
    return {
      ...next,
      anchor: i,
      links: combine(links, [[s.anchor, i]], s.remove),
    };
  }
  if (s.mode === 2) {
    if (!net[s.anchor].some((e) => e.to === i))
      return {
        ...next,
        anchor: i,
        error: "Toca el primer hexágono del ramal.",
      };
    return {
      ...next,
      anchor: -1,
      links: combine(links, segment(net, s.anchor, i) as Link[], s.remove),
    };
  }
  const options = paths(net, s.anchor, i);
  return {
    ...next,
    anchor: -1,
    options,
    error: options.length ? "" : "Los dos puntos no están conectados.",
  };
}
export const fields = [
  "Velocidad",
  "Adelantar",
  "Carriles",
  "Sentido",
  "Vehículos",
  "Prioridad",
  "Giros",
  "Reparar",
  "Mejorar",
];
export function editBatch(
  net: Net,
  links: Link[],
  dir: number,
  field: number,
  value: number,
  bit = 0,
  world?: World,
) {
  const next = { ...net },
    values = new Set<string>();
  let total = 0,
    error = "";
  for (const [x, y] of links) {
    const forward = net[x]?.find((e) => e.to === y),
      back = net[y]?.find((e) => e.to === x);
    if (!forward || !back) {
      error = "La red ha cambiado. Repite la selección.";
      continue;
    }
    if (field === 7) {
      total += cfg.repair;
      continue;
    }
    for (const reversed of [false, true]) {
      if (
        field !== 8 &&
        field !== 3 &&
        ((dir === 1 && reversed) || (dir === 2 && !reversed))
      )
        continue;
      const i = reversed ? y : x,
        j = reversed ? x : y,
        e = reversed ? back : forward;
      const n: Edge = { ...e };
      const before = [
        e.speed,
        e.passing ? "Sí" : "No",
        e.lanes,
        e.lanes ? "Abierto" : "Cerrado",
        e.mask & (1 << bit) ? "Permitido" : "Restringido",
        ["Libre", "STOP", "Ceda", "Semáforo"][e.rule],
        e.ban & (1 << bit) ? "Prohibido" : "Permitido",
        "",
        names[e.type],
      ][field];
      if (field !== 6) values.add(String(before));
      let cost = 0;
      if (field === 0) n.speed = value;
      if (field === 1) {
        if (![3, 5, 6, 17, 18, 19, 21, 22, 23, 24].includes(e.type) || e.rev)
          error =
            "Selecciona avenidas, convencionales o autovías sin reversible.";
        n.passing = !!value;
        cost = e.passing !== n.passing ? cfg.mark : 0;
      }
      if (field === 2) {
        if (isMotorway(e.type) || e.rev || !e.lanes || e.type === 15)
          error = "Perfil fijo o sentido cerrado. Revisa la selección.";
        n.lanes = value;
        cost = Math.max(0, value - e.lanes) * cfg.extra;
      }
      if (field === 3) {
        if (
          ![0, 1, 2, 3, 4, 5, 7, 16, 17, 18, 19, 20, 21, 22, 23].includes(
            e.type,
          ) ||
          e.rev
        )
          error = "El tipo de vía no admite esta modificación de sentido.";
        n.lanes =
          value === 0 || value === (reversed ? 2 : 1) ? e.lanes || 1 : 0;
        cost = Math.max(0, n.lanes - e.lanes) * cfg.extra;
      }
      if (field === 4) {
        if (value && bit === 5 && !e.sidewalk && e.type !== 8)
          error = "Los peatones necesitan aceras o una vía peatonal.";
        n.mask = value ? e.mask | (1 << bit) : e.mask & ~(1 << bit);
      }
      if (field === 5) {
        n.rule = value;
        if (value === 3 && e.rule !== 3) cost = cfg.signal;
      }
      if (field === 6) {
        // Turn permissions belong to the incoming arm at the destination.
        const dest = next[j].find((f) => f.to === i)!;

        values.add(dest.ban & (1 << bit) ? "Prohibido" : "Permitido");
        next[j] = next[j].map((f) =>
          f.to === i
            ? { ...f, ban: value ? f.ban & ~(1 << bit) : f.ban | (1 << bit) }
            : f,
        );
        continue;
      }
      if (field === 8) {
        const type = [2, 3, 5, 19, 20, 21, 22, 23, PEDESTRIAN_STREET][value];
        if (
          ![0, 2, 3, 4, 5, 7, 16, 17, 18, 19, 20, 21, 22, 23, 25].includes(
            e.type,
          ) ||
          e.rev ||
          !e.lanes
        )
          error = "Elige vías de superficie de doble sentido.";
        if (e.type !== type) {
          const old = defaults(e.type),
            base = defaults(type);
          // Keep deliberate customization but update inherited settings to the new class.
          for (const k of [
            "speed",
            "mask",
            "parking",
            "sidewalk",
            "median",
            "access",
          ] as const) {
            if (e[k] === old[k]) Object.assign(n, { [k]: base[k] });
          }
          n.type = type;
          cost = Math.ceil((cfg.price[type] * cfg.factor[e.ground]) / 2);
          if (type === PEDESTRIAN_STREET) {
            Object.assign(n, {lanes:1, speed:30, mask:51, sidewalk:true, parking:false, median:false, rev:false, ring:0, turbo:false, aux:0, climb:false, passing:false, access:true, limits:[], exclusive:-1});
          } else if (type === 20) {
            n.lanes = 1;
            n.climb = false;
            n.passing = false;
          } else if ([3, 23].includes(type) && e.lanes < 2) {
            n.lanes = 2;
            cost += cfg.extra;
          }
          if (![3, 5, 17, 19, 22].includes(type)) n.climb = false;
        }
      }
      n.paid += cost;
      total += cost;
      next[i] = next[i].map((f) => (f.to === j ? n : f));
    }
  }
  return {
    next,
    total,
    error: error || problem(next) || (world ? urbanConstructionProblem(world,net,next) : ""),
    current: values.size > 1 ? "Configuración mixta" : ([...values][0] ?? ""),
  };
}
