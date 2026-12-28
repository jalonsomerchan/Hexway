import { cfg as c } from "./config.ts";
import type { Edge } from "./roads.ts";

/** All values are editable game-balance parameters, not real-world limits. */
export type RoadProfile = {
  daily: number; // comfortable motor-vehicle passages per simulated day, per lane
  occupancy: number; // comfortable vehicles simultaneously in one directional lane
  base: number; // infrastructure risk multiplier at light traffic
  overload: number; // growth in per-vehicle danger as comfortable capacity is exceeded
  upkeep: number;
  wear: number;
  steepness: number; // greater than one means hills/mountains reduce speed more
  wet: number; // additional rain/mist speed penalty relative to other road surfaces
  description: string;
  color?: string;
};
const profile = (
  daily: number,
  occupancy: number,
  base: number,
  overload: number,
  upkeep: number,
  wear: number,
  steepness: number,
  wet: number,
  description: string,
  color?: string,
): RoadProfile => ({
  daily,
  occupancy,
  base,
  overload,
  upkeep,
  wear,
  steepness,
  wet,
  description,
  color,
});
export const roadProfiles: Record<number, RoadProfile> = {
  0: profile(
    40,
    1.3,
    1.0,
    1.8,
    1,
    1,
    1,
    1,
    "Acceso residencial y peatones; poco tráfico.",
  ),
  1: profile(65, 1.9, 0.94, 1.6, 1, 1, 1, 1, "Circulación en un solo sentido."),
  2: profile(50, 1.65, 0.95, 1.5, 1, 1, 1, 1, "Accesos urbanos y giros.", "#3f7588"),
  3: profile(
    100,
    2.4,
    0.84,
    1.1,
    1,
    1,
    1,
    1,
    "Avenida urbana de mayor capacidad.",
  ),
  4: profile(95, 2.4, 0.72, 1.1, 1, 1, 1, 1, "Bulevar con mediana."),
  5: profile(
    100,
    2.6,
    0.89,
    1.45,
    1,
    1,
    1,
    1,
    "Carretera convencional de conexión.",
  ),
  6: profile(
    180,
    3.8,
    0.52,
    0.65,
    1,
    1,
    1,
    1,
    "Autovía 2+2, acceso solo por rampas.",
  ),
  7: profile(
    35,
    1.4,
    1.0,
    2.1,
    1,
    1,
    1,
    1,
    "Acceso local, no diseñada para tráfico de paso.",
  ),
  8: profile(0, 0, 1, 0, 1, 1, 1, 1, "Vía para peatones."),
  9: profile(0, 0, 1, 0, 1, 1, 1, 1, "Vía para bicicletas."),
  10: profile(
    65,
    1.9,
    0.8,
    1.35,
    1,
    1,
    1,
    1,
    "Carril reservado para autobuses.",
  ),
  11: profile(
    90,
    2.4,
    0.93,
    1.35,
    1,
    1,
    1,
    1,
    "Puente con capacidad condicionada por su sección.",
  ),
  12: profile(
    100,
    2.5,
    0.9,
    1.4,
    1,
    1,
    1,
    1,
    "Túnel sin pendiente superficial.",
  ),
  13: profile(105, 2.5, 0.84, 1.2, 1, 1, 1, 1, "Calzada a otro nivel."),
  14: profile(80, 2, 0.95, 1.4, 1, 1, 1, 1, "Glorieta."),
  15: profile(80, 1.9, 0.88, 1.4, 1, 1, 1, 1, "Rampa unidireccional."),
  16: profile(60, 1.7, 0.98, 1.8, 1, 1, 1, 1, "Travesía con aceras y accesos."),
  17: profile(115, 2.7, 0.75, 1.25, 1, 1, 1, 1, "Variante de tráfico de paso."),
  18: profile(130, 3, 0.67, 1, 1, 1, 1, 1, "Circunvalación con mediana."),
  19: profile(
    60,
    1.8,
    0.86,
    2.2,
    1.12,
    1.15,
    1.15,
    1,
    "Conexión secundaria económica. Segura con poco tráfico, peligrosa si se satura.",
  ),
  20: profile(
    25,
    1.1,
    1.25,
    2.7,
    2.2,
    2.75,
    1.65,
    0.72,
    "Camino barato, baja capacidad; desgaste rápido y poca adherencia con lluvia.",
    "#b09368",
  ),
  21: profile(
    45,
    1.7,
    0.92,
    1.8,
    0.65,
    0.52,
    0.88,
    0.92,
    "Pavimento de cemento, inversión inicial mayor y mantenimiento bajo.",
    "#a0a9aa",
  ),
  22: profile(
    135,
    2.9,
    0.68,
    1.0,
    0.95,
    0.8,
    0.9,
    1,
    "Carretera nacional, arcén y firme para tráfico interurbano sostenido.",
  ),
  24: profile(
    220,
    4.5,
    0.42,
    0.45,
    0.7,
    0.55,
    0.8,
    1,
    "Autopista 2+2, acceso solo por enlaces; mayor capacidad, mejor firme y menor desgaste.",
    "#34445c",
  ),
  25: profile(22, 1.15, 0.68, 2.8, 0.85, 0.85, 1, 1,
    "Calle de prioridad peatonal, 30 km/h. Tráfico local de coches y furgonetas, bicicletas y peatones; no camiones ni autobuses.",
    "#ba7858"),
  23: profile(
    155,
    3.25,
    0.57,
    0.8,
    0.85,
    0.7,
    0.88,
    1,
    "Vía rápida 2+2 con mediana; sin accesos directos, admite cruces señalizados.",
  ),
};
export const roadProfile = (type: number) =>
  roadProfiles[type] ?? roadProfiles[5];
export const ruralSurface = (type: number) => roadProfile(type).color;
export const roadSafetyGrade = (type: number) => {
  const b = roadProfile(type).base;
  return b <= 0.6 ? "Muy alta" : b <= 0.75 ? "Alta" : b <= 1 ? "Media" : "Baja";
};
export const conventionalClass = (type: number) =>
  [5, 17, 18, 19, 20, 21, 22].includes(type);
export function surfaceSlope(e: Pick<Edge, "type" | "ground">) {
  return e.type === 12
    ? 1
    : Math.pow(c.slope[e.ground] || 1, roadProfile(e.type).steepness);
}
export function extraWeatherSpeed(type: number, weather: number) {
  return weather ? roadProfile(type).wet : 1;
}
export function directionalTraffic(
  e: Pick<Edge, "type" | "lanes">,
  load = 0,
  daily = 0,
) {
  const p = roadProfile(e.type),
    lanes = Math.max(0, e.lanes),
    capacity = p.daily * lanes,
    occupancy = p.occupancy * lanes;
  const ratio =
    capacity && occupancy
      ? Math.max(Math.max(0, load) / occupancy, Math.max(0, daily) / capacity)
      : 0;
  // At light traffic there is no overload penalty. Above comfortable design capacity,
  // risk per vehicle grows quadratically with saturation; cap it to protect game balance.
  const penalty = 1 + Math.min(4, p.overload * Math.max(0, ratio - 0.8) ** 2);
  return { capacity, occupancy, ratio, penalty, base: p.base, daily, load };
}
export function loadDelay(e: Pick<Edge, "type" | "lanes">, load: number) {
  const { ratio } = directionalTraffic(e, load);
  return Math.min(20, Math.max(0, ratio - 0.8) ** 2 * 3);
}
export const simulatedDaySeconds = c.week / 7;
export const volumeSmoothing = 0.12;
export const recentVolume = (rate: number | undefined) =>
  Math.max(0, rate ?? 0) * simulatedDaySeconds;

// The same physical condition influences both estimated travel and real speed.
export function wearSpeedFactor(wear: number) {
  return 1 - c.wearMaxSpeedLoss * Math.max(0, Math.min(100, wear || 0)) / 100;
}
export function wearForVehicle(v: number) {
  if (v === 5) return 0;
  if (v === 4) return c.wearBike;
  if (v === 2 || v === 3) return c.wearHeavy;
  if (v === 1) return c.wearVan;
  return c.wearCar;
}
