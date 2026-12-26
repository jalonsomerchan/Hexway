import { isMotorway } from "./config.ts";
import type { Edge, Net } from "./roads.ts";

export const equipmentCosts = {
  direction: 55,
  variable: 125,
  overpass: 220,
  median: 70,
  guardrail: 35,
};
export const equipmentDefaults = () => ({
  guideTo: -1,
  variableLimit: 0,
  guardrail: false,
});

/** A variable panel reduces the maximum during adverse weather or traffic saturation. */
export function variableCap(e: Edge, weather = 0, load = 0) {
  const mode = e.variableLimit ?? 0;
  if (!mode) return Infinity;
  const wet = weather === 2 ? 0.6 : weather === 1 ? 0.8 : 1;
  const traffic = mode === 2 && load >= Math.max(1, e.lanes) * 2 ? 0.7 : 1;
  const factor = Math.min(wet, traffic);
  if (factor === 1) return Infinity;
  return Math.min(e.speed, Math.max(5, Math.floor((e.speed * factor) / 5) * 5));
}

/** Wayfinding saves a small amount of effective journey time, not physical speed. */
export function guidanceFactor(e: Edge, destination: number) {
  return destination >= 0 && e.guideTo === destination ? 0.92 : 1;
}

export type EquipmentPatch = Pick<
  Partial<Edge>,
  "guideTo" | "variableLimit" | "overpass" | "median" | "guardrail"
>;

/** Install road equipment on the chosen direction. Shared physical elements
 * affect both carriageways and are charged once for the physical link.
 */
export function equip(net: Net, i: number, j: number, patch: EquipmentPatch) {
  const edge = net[i]?.find((e) => e.to === j);
  const back = net[j]?.find((e) => e.to === i);
  const fail = (error: string) => ({ next: net, total: 0, error });
  if (!edge || !back) return fail("Elige un tramo existente");
  if (
    patch.variableLimit !== undefined &&
    ![0, 1, 2].includes(patch.variableLimit)
  )
    return fail("Modo de límite no válido");
  if (
    [8, 9].includes(edge.type) &&
    (patch.variableLimit ||
      patch.guideTo! >= 0 ||
      patch.guardrail ||
      patch.median)
  )
    return fail("Equipamiento para vías motorizadas");
  if (patch.median === false && [edge, back].some((e) => isMotorway(e.type)))
    return fail("La autovía mantiene su mediana");
  if (
    patch.overpass &&
    [edge, back].some((e) => [6, 8, 9, 11, 12, 13, 15, 24].includes(e.type))
  )
    return fail(
      "Pasarela disponible en carreteras de superficie con acceso local",
    );
  const next = { ...net };
  const shared: EquipmentPatch = {};
  for (const k of ["overpass", "median", "guardrail"] as const)
    if (patch[k] !== undefined) shared[k] = patch[k];
  const direction =
    patch.guideTo !== undefined ? { guideTo: patch.guideTo } : {};
  const variable =
    patch.variableLimit !== undefined
      ? { variableLimit: patch.variableLimit }
      : {};
  const total =
    (patch.guideTo! >= 0 && (edge.guideTo ?? -1) < 0
      ? equipmentCosts.direction
      : 0) +
    (patch.variableLimit && !edge.variableLimit ? equipmentCosts.variable : 0) +
    (shared.overpass && !edge.overpass && !back.overpass
      ? equipmentCosts.overpass
      : 0) +
    (shared.median && !edge.median && !back.median
      ? equipmentCosts.median
      : 0) +
    (shared.guardrail && !edge.guardrail && !back.guardrail
      ? equipmentCosts.guardrail
      : 0);
  const apply = (e: Edge, changes: EquipmentPatch, cost: number) => ({
    ...e,
    ...changes,
    ...(changes.overpass ? { raised: false } : {}),
    paid: e.paid + cost,
  });
  next[i] = net[i].map((e) =>
    e === edge ? apply(e, { ...shared, ...direction, ...variable }, total) : e,
  );
  if (Object.keys(shared).length)
    next[j] = net[j].map((e) => (e === back ? apply(e, shared, 0) : e));
  return { next, total, error: "" };
}
