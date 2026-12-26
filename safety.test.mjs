import test from "node:test";
import assert from "node:assert/strict";
import { cfg } from "./config.ts";
import { defaults, build } from "./roads.ts";
import { generate, id, near } from "./world.ts";
import { Sim, initial } from "./sim.ts";
import { command, sample, tick } from "./operations.ts";
import {
  targetSpeed,
  driver,
  posted,
  riskFactor,
  configureJunction,
  approach,
  greenLight,
  settleSafety,
  observations,
  junctionVisibility,
} from "./safety.ts";
import { migrate } from "./migration.ts";
const w = generate(0, 128),
  a = w.cities[0].i,
  b = a + 1,
  d = b + 1;
const car = (p, id = 0) => ({
  id,
  p,
  k: 0,
  x: 0,
  s: 0,
  v: 0,
  l: 0,
  wait: 0,
  born: 0,
});
test("el conductor imprudente excede el límite real pero no con radar o badén", () => {
  const e = { ...defaults(2), ground: 0, to: b, speed: 30 };
  assert.equal(driver(0), 2);
  assert.ok(targetSpeed(car([a, b]), e) > 30);
  assert.ok(targetSpeed(car([a, b]), { ...e, radar: true }) <= 30);
  assert.ok(targetSpeed(car([a, b]), { ...e, bump: true }) <= 20);
  assert.ok(targetSpeed(car([a, b]), { ...e, raised: true }) <= 20);
  assert.equal(posted({ ...e, school: true, speed: 90 }), 30);
});
test("velocidad urbana, lluvia, ceda con baja visibilidad y distancia elevan el riesgo", () => {
  const e = { ...defaults(2), ground: 0, to: b, speed: 30 };
  const risk = (
    speed,
    urban = false,
    weather = 0,
    rule = 1,
    vis = 1,
    gap = 0,
    edge = e,
  ) => riskFactor(edge, speed, urban, weather, 0, rule, vis, true, gap);
  assert.ok(risk(55, true) > risk(55, false));
  assert.ok(risk(55, true) > risk(30, true));
  assert.ok(risk(30, true, 1) > risk(30, true, 0));
  assert.ok(risk(30, true, 0, 2, 0.4) > risk(30, true, 0, 1, 0.4));
  assert.ok(risk(30, true, 0, 2, 0.4, 1) > risk(30, true, 0, 2, 0.4, 0));
  assert.ok(risk(20, true, 0, 1, 1, 0, { ...e, bump: true }) < risk(40, true));
});
test("un accidente cobra aunque no haya ciudad conectada ni servicio de emergencia", () => {
  const net = build(w, {}, [a, b], 5).next,
    s = new Sim(w, net, false);
  const old = s.state.cash,
    spent = s.state.spent;
  command(s, {
    action: "random",
    value: 2,
    i: a,
    j: b,
    cause: "Exceso de velocidad",
  });
  assert.equal(s.state.ops.safety.accidents, 1);
  assert.equal(s.state.ops.safety.losses, cfg.accidentLoss[1]);
  assert.ok(s.state.cash <= old - cfg.accidentLoss[1]);
  assert.ok(s.state.spent >= spent + cfg.accidentLoss[1]);
  assert.equal(s.state.ops.incidents[0].cause, "Exceso de velocidad");
  const cash = s.state.cash;
  command(s, { action: "random", value: 2, i: a, j: b });
  assert.equal(s.state.cash, cash);
});
test("las señales se asignan por entrada, no por salida, y un semáforo coordina todo el cruce", () => {
  const i = id(40, 40),
    [x, y, z] = near(i);
  let net = build(w, {}, [x, i, y], 5).next;
  net = build(w, net, [z, i], 5).next;
  net = configureJunction(net, i, x, 0).next;
  net = configureJunction(net, i, y, 1).next;
  assert.equal(
    approach(
      net,
      x,
      i,
      net[i].find((e) => e.to === z),
    ).rule,
    0,
  );
  assert.equal(
    approach(
      net,
      y,
      i,
      net[i].find((e) => e.to === z),
    ).rule,
    1,
  );
  assert.equal(
    approach(
      net,
      z,
      i,
      net[i].find((e) => e.to === x),
    ).rule,
    2,
  );
  net = configureJunction(net, i, x, 3).next;
  for (let t = 0; t < 18; t += 0.1) {
    const pass = [x, y, z].filter((from) =>
      greenLight(net, from, i, net[i][0], t, {}),
    );
    const axes = new Set(pass.map((from) => near(i).indexOf(from) % 3));
    assert.ok(axes.size <= 1);
  }
  net = configureJunction(net, i, x, 0).next;
  assert.equal(approach(net, y, i, net[i][0]).rule, 2);
});
test("en vías reales del simulador hay exceso medido y el radar lo elimina", () => {
  const path = Array.from({ length: 8 }, (_, k) => a + k);
  const make = (radar) => {
    const net = build(w, {}, path, 2).next;
    for (const es of Object.values(net))
      for (const e of es) {
        e.speed = 25;
        e.radar = radar;
      }
    const s = new Sim(w, net, true);
    s.state.cars.push(car(path));
    for (let j = 0; j < 110; j++) s.step(0);
    return s;
  };
  const yes = make(false),
    no = make(true);
  assert.ok(
    Object.values(yes.state.ops.stats).some((m) => observations(m).excess > 0),
  );
  assert.ok(
    Object.values(no.state.ops.stats).every(
      (m) => observations(m).excess === 0,
    ),
  );
  assert.ok(yes.state.ops.safety.exposure > 0);
});
test("se premia la mejora semanal de seguridad por exposición, no reducir el tráfico", () => {
  const s = initial();
  s.time = cfg.week;
  s.ops.safety.weeklyExposure = 1000;
  s.ops.safety.weeklyCrashes = 5;
  settleSafety(s, false);
  assert.equal(s.ops.safety.previousRate, 5);
  s.week++;
  s.time += cfg.week;
  s.ops.safety.weeklyExposure = 2000;
  s.ops.safety.weeklyCrashes = 5;
  const cash = s.cash;
  settleSafety(s, false);
  assert.equal(s.cash, cash + cfg.safetyBonus);
  assert.equal(s.ops.safety.bonus, cfg.safetyBonus);
  assert.equal(s.ops.safety.weeklyExposure, 0);
});
test("la migración mantiene los datos anteriores y añade métricas sin pérdida", () => {
  const net = build(w, {}, [a, b], 5).next,
    state = initial();
  delete state.ops.safety;
  delete net[a][0].approach;
  const s = migrate({ version: 2, net, state });
  assert.equal(s.state.ops.safety.losses, 0);
  assert.equal(s.net[a][0].approach, -1);
});
test("vegetación, entorno urbano y giro reducen visibilidad", () => {
  const net = build(w, {}, [a, b, d], 5).next,
    old = w.t[a];
  w.t[a] = 0;
  const clear = junctionVisibility(w, net, a, b, false, d);
  w.t[a] = 1;
  assert.ok(junctionVisibility(w, net, a, b, true, d) < clear);
  w.t[a] = old;
});
test("el acceso STOP exige detenerse; el ceda libre atraviesa antes aun con la misma salida", () => {
  const i = id(40, 40),
    [x, y, z] = near(i);
  const old = w.t.slice();
  w.t.fill(0);
  const run = (role) => {
    let net = build(w, {}, [x, i, y], 5).next;
    net = build(w, net, [z, i], 5).next;
    net = configureJunction(net, i, x, role).next;
    const s = new Sim(w, net, true);
    const v = car([x, i, y], 1);
    s.state.cars.push(v);
    let waited = false;
    for (let n = 0; n < 600 && !s.state.done; n++) {
      s.step(0);
      if (v.k === 0 && v.x > 0.97 && v.s === 0) waited = true;
    }
    assert.equal(s.state.done, 1);
    return { duration: s.state.seconds, waited };
  };
  try {
    const stop = run(1),
      yielding = run(2);
    assert.ok(stop.waited);
    assert.ok(stop.duration > yielding.duration);
    assert.ok(!yielding.waited);
  } finally {
    w.t.set(old);
  }
});
test("con idéntica exposición, red urbana rápida produce más accidentes y pérdidas que red protegida", () => {
  function simulate(safe) {
    let accidents = 0,
      loss = 0,
      exposure = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const w = generate(seed, 128);
      w.t.fill(0);
      const a = w.cities[0].i;
      const p = Array.from({ length: 15 }, (_, k) => a + k),
        net = build(w, {}, p, 2).next;
      for (const es of Object.values(net))
        for (const e of es) {
          e.speed = safe ? 30 : 65;
          e.radar = safe;
        }
      const s = new Sim(w, net, false);
      for (let t = 1; t <= 420; t++) {
        s.state.time = t;
        tick(s);
        s.state.cars = Array.from({ length: 12 }, (_, k) => ({
          ...car(p, k + 1),
          k,
          x: 0.5,
          s: safe ? 28 : 65,
        }));
        sample(s);
      }
      accidents += s.state.ops.safety.accidents;
      loss += s.state.ops.safety.losses;
      exposure += s.state.ops.safety.exposure;
    }
    return { accidents, loss, exposure };
  }
  const fast = simulate(false),
    safe = simulate(true);
  assert.equal(fast.exposure, safe.exposure);
  assert.ok(fast.accidents > safe.accidents);
  assert.ok(fast.loss > safe.loss);
});
