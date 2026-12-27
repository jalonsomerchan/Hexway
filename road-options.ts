import { urbanTiles, urbanSegment, urbanRestriction } from "./urban-zones.ts";
import { isMotorway } from "./config.ts";
import { problem, ring, segment, updatePair } from "./mobility.ts";
import { build, side, type Edge, type Net } from "./roads.ts";
import { layer, near, X, Y, type World } from "./world.ts";

type Result = { next: Net; total: number; error: string };
const reject = (net: Net, error: string): Result => ({
  next: net,
  total: 0,
  error,
});
function checked(result: { next: Net; total: number }): Result {
  return { ...result, error: ("error" in result ? String(result.error) : "") || problem(result.next) };
}
export function auxEligible(net: Net, i: number, e: Edge, mode: number) {
  if (!isMotorway(e.type) || !e.lanes || !mode) return false;
  // A merge must enter the selected direction from an actual one-way ramp.
  if (mode === 1)
    return (net[i] ?? []).some((r) => {
      if (r.type !== 15) return false;
      const incoming = net[r.to]?.find((a) => a.to === i);
      return !!incoming?.lanes && !(r.ban & (1 << side(i, e.to)));
    });
  const origin = net[e.to]?.find((r) => r.to === i);
  return (
    !!origin &&
    (net[e.to] ?? []).some(
      (r) =>
        r.type === 15 && r.lanes && !(origin.ban & (1 << side(e.to, r.to))),
    )
  );
}
export function installAux(
  net: Net,
  i: number,
  e: Edge,
  mode: -1 | 0 | 1,
): Result {
  if (!isMotorway(e.type) || (mode !== 0 && !auxEligible(net, i, e, mode)))
    return reject(
      net,
      "Selecciona la autovía justo antes de una salida o después de una incorporación.",
    );
  return checked(updatePair(net, [[i, e.to]], { aux: mode }));
}
export function climbEligible(e: Edge) {
  return (
    [3, 5, 17, 19, 22].includes(e.type) &&
    [2, 3].includes(e.ground) &&
    e.lanes > 0 &&
    e.lanes <= 2 &&
    !e.rev &&
    !e.turn &&
    e.exclusive < 0 &&
    !e.ring
  );
}
export function installClimb(
  net: Net,
  links: number[][],
  enabled: boolean,
): Result {
  const edges = links.map(([i, j]) => net[i]?.find((e) => e.to === j));
  if (edges.some((e) => !e || (enabled && !climbEligible(e))))
    return reject(
      net,
      "El carril de vehículos lentos requiere pendiente y un tramo convencional compatible.",
    );
  return checked(
    updatePair(
      net,
      links,
      enabled ? { lanes: 2, climb: true, passing: false } : { climb: false },
    ),
  );
}
export function configureT(net: Net, i: number, stop = false): Result {
  const arms = net[i] ?? [];
  if (
    arms.length !== 3 ||
    arms.some(
      (e) =>
        [6, 8, 9, 15, 24].includes(e.type) ||
        e.ring ||
        !e.lanes ||
        !net[e.to]?.some((f) => f.to === i && f.lanes),
    )
  )
    return reject(
      net,
      "Selecciona un cruce en T de tres brazos de superficie y doble sentido.",
    );
  const through = arms.find((a) =>
    arms.some((b) => Math.abs(side(i, a.to) - side(i, b.to)) === 3),
  );
  if (!through)
    return reject(
      net,
      "Los dos brazos de la vía principal deben estar alineados.",
    );
  const throughSides = [side(i, through.to), (side(i, through.to) + 3) % 6];
  const next = { ...net };
  for (const a of arms) {
    const approach = throughSides.includes(side(i, a.to)) ? 0 : stop ? 1 : 2;
    next[a.to] = net[a.to].map((f) => (f.to === i ? { ...f, approach } : f));
  }
  next[i] = arms.map((a) => ({ ...a, rule: 0 }));
  return checked({ next, total: 0 });
}
export function turboRing(net: Net, i: number, diameter = 2): Result {
  if ((net[i]?.length ?? 0) < 3)
    return reject(net, "La glorieta turbo requiere al menos tres brazos.");
  return ring(net, i, 2, diameter, true);
}

function valid(w: World, i: number) {
  return i >= 0 && i < layer && X(i) < w.n && Y(i) < w.n && w.t[i] !== 7;
}
export function serviceParallel(
  w: World,
  net: Net,
  i: number,
  j: number,
  direction: -1 | 1,
  whole = false,
): Result {
  if (
    i >= layer ||
    j >= layer ||
    !isMotorway(net[i]?.find((e) => e.to === j)?.type)
  )
    return reject(net, "Selecciona un tramo de autovía en superficie.");
  const links = whole ? segment(net, i, j) : [[i, j]];
  const path = [links[0][0], ...links.map((a) => a[1])];
  // Constant axial translation gives an adjacent, parallel chain without
  // creating any implicit connection across the main carriageway.
  const shift = (side(i, j) + direction + 6) % 6;
  const service = path.map((a) => near(a)[shift]);
  if (
    service.some(
      (a) =>
        !valid(w, a) ||
        path.includes(a) ||
        net[a]?.some((e) => isMotorway(e.type) || e.type === 15),
    )
  )
    return reject(
      net,
      "No hay espacio en ese margen: cambia de lado o selecciona un tramo más corto.",
    );
  if (
    service.some(
      (a, k) =>
        k > 0 &&
        net[service[k - 1]]?.some(
          (e) => e.to === a && ![7, 2].includes(e.type),
        ),
    )
  )
    return reject(
      net,
      "El margen seleccionado ya tiene otra carretera. Conéctala manualmente.",
    );
  return checked(build(w, net, service, 2, true));
}
export function bypassRing(
  w: World,
  net: Net,
  i: number,
  radius: number,
): Result {
  if (!w.cities.some((c) => c.i === i))
    return reject(net, "Selecciona una ciudad.");
  let a = i;
  for (let k = 0; k < radius; k++) a = near(a)[0];
  const path = [a];
  for (const dir of [2, 3, 4, 5, 0, 1])
    for (let k = 0; k < radius; k++) {
      a = near(a)[dir];
      path.push(a);
    }
  const urban = urbanTiles(w);
  if (path.slice(1).some((j,k)=>urbanSegment(urban,path[k],j)))
    return reject(net, urbanRestriction + " Aumenta el radio de la circunvalación.");
  if (
    path.at(-1) !== path[0] ||
    path.some(
      (a) =>
        !valid(w, a) ||
        net[a]?.some((e) => isMotorway(e.type) || e.type === 15),
    )
  )
    return reject(
      net,
      "La circunvalación encuentra una reserva, el límite de mapa o una autovía. Prueba otro radio.",
    );
  if (
    path.some(
      (a, k) =>
        k > 0 &&
        net[path[k - 1]]?.some((e) => e.to === a && ![18, 23].includes(e.type)),
    )
  )
    return reject(
      net,
      "La circunvalación sustituiría una carretera existente. Usa el trazado manual.",
    );
  return checked(build(w, net, path, 23, true));
}
