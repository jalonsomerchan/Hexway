import { settleSafety } from "./safety.ts";
import { cfg as c } from "./config.ts";
import type { World } from "./world.ts";
import type { initial } from "./sim.ts";
type Ledger = ReturnType<typeof initial>;
export function score(s: Ledger, w: World) {
  let population = w.cities.reduce(
    (n, a) => n + (s.served.includes(a.i) ? a.pop : 0),
    0,
  );
  return Math.round(
    (s.done * 10 + population / 10) /
      (1 +
        s.seconds / Math.max(1, s.done) / 90 +
        s.delay / Math.max(1, s.moving)) +
      Math.max(0, s.earned - s.spent) / 100,
  );
}
export function objective(s: Ledger) {
  return s.goal === 1
    ? { label: "Población atendida", value: s.people }
    : s.goal === 2
      ? { label: "Viajes sin colas largas", value: s.fast }
      : { label: "Viajes completados", value: s.weekly };
}
export function settle(s: Ledger, w: World, free: boolean, maint: number) {
  if (!free && objective(s).value >= s.target && s.wins < s.week) {
    s.cash += c.grant;
    s.earned += c.grant;
    s.wins = s.week;
    s.region.tier = Math.min(2, s.region.tier + 1);
  }
  if (s.time < s.week * c.week) return;
  settleSafety(s, free);
  if (!free) {
    let gain = c.income + s.served.length * 50;
    s.cash += gain - maint;
    s.earned += gain;
    s.spent += maint;
    s.bad = s.cash < 0 || s.weekly < s.failed * 0.05 ? s.bad + 1 : 0;
  }
  for (let b of w.cities)
    if (s.served.includes(b.i)) b.pop = Math.round(b.pop * (1 + c.growth));
  s.week++;
  s.goal =
    s.people && s.week % 3 === 2 ? 1 : s.fast > 8 && s.week % 3 === 0 ? 2 : 0;
  s.target =
    s.goal === 1
      ? s.people
      : s.goal === 2
        ? Math.ceil(s.fast * 0.9)
        : Math.max(10, Math.min(400, Math.floor(s.weekly * 0.95) + 5));
  s.weekly = s.failed = s.fast = s.people = 0;
  s.served = [];
  s.unmet = {};
}
