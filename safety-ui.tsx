import { urbanTiles, urbanSegment } from "./urban-zones.ts";
import { isMotorway } from "./config.ts";
import { roadProfile, roadSafetyGrade } from "./road-classes";
import { useEffect, useRef, useState } from "react";
import { equip, equipmentCosts, type EquipmentPatch } from "./equipment";
import "./equipment.css";
import type { ConstructionPlan } from "./construction";
import { Check, X, Shield, Gauge } from "lucide-react";
import { cfg as c, names } from "./config";
import type { Board } from "./board";
import { straightPosition } from "./geometry";
import { xy, dist, layer, type World } from "./world";
import { type Net, type Edge } from "./roads";
import type { Ops } from "./operations";
import { audit, observations, posted, arms, configureJunction } from "./safety";
import { side } from "./roads";

export function BuildBubble({
  board,
  anchor,
  title,
  cost,
  length,
  speed,
  works,
  canBuild,
  cancel,
  confirm,
}: {
  board: Board;
  anchor: number;
  title: string;
  cost: number;
  length?: number;
  speed?: number;
  works?: ConstructionPlan;
  canBuild: boolean;
  cancel: () => void;
  confirm: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0,
      last = "";
    function place() {
      const signature = [
        board.x,
        board.y,
        board.z,
        board.previewX,
        innerWidth,
        innerHeight,
      ].join();
      if (box.current && signature !== last) {
        last = signature;
        const [u, v] = straightPosition(board.net,anchor) ?? xy(anchor);
        const projected = board.path.includes(anchor) ? board.previewX ?? u : u;
        const x = (projected - board.left) * board.z,
          y = (v - board.top) * board.z;
        const el = box.current;
        const px = Math.max(
          el.offsetWidth / 2 + 8,
          Math.min(innerWidth - el.offsetWidth / 2 - 8, x),
        );
        const panel = document
          .querySelector(".roads,.toolbox")
          ?.getBoundingClientRect();
        const lower = Math.min(
          innerHeight - 80,
          (panel?.top ?? innerHeight) - 8,
        );
        const upper = innerHeight < 600 ? 54 : 72;
        const top = Math.max(
          upper,
          Math.min(lower - el.offsetHeight - 8, y - el.offsetHeight - 14),
        );
        el.style.left = px + "px";
        el.style.top = top + "px";
        el.style.setProperty(
          "--tail",
          Math.max(
            14,
            Math.min(el.offsetWidth - 14, x - px + el.offsetWidth / 2),
          ) + "px",
        );
        el.classList.toggle(
          "offscreen",
          x < 0 || x > innerWidth || y < 0 || y > innerHeight,
        );
      }
      frame = requestAnimationFrame(place);
    }
    place();
    return () => cancelAnimationFrame(frame);
  }, [anchor, board, canBuild, cost, title, length, speed, works?.duration]);
  return (
    <div
      ref={box}
      className="build-bubble"
      role="dialog"
      aria-label="Confirmar construcción"
    >
      <strong>{title}</strong>
      <div className="build-bubble-data">
        <b>{cost.toLocaleString("es-ES")} monedas</b>
        {length !== undefined && <span>{length.toFixed(1)} km</span>}
        {speed !== undefined && <span>{speed} km/h</span>}
      </div>
      {!!works?.duration && (
        <small>
          Obras · {works.duration} s ·{" "}
          {works.closed ? `${works.closed} cerrados` : ""}
          {works.partial
            ? `${works.closed ? " · " : ""}${works.partial} parciales`
            : ""}
        </small>
      )}
      {works && !works.duration && <small>Construcción inmediata</small>}
      {!canBuild && <small>Presupuesto insuficiente</small>}
      <div className="row">
        <button onClick={cancel} aria-label="Cancelar construcción">
          <X size={18} />
        </button>
        <button data-pad-default className="active" disabled={!canBuild} onClick={confirm}>
          <Check size={18} /> Construir
        </button>
      </div>
    </div>
  );
}
const arrows = ["E", "SE", "SO", "O", "NO", "NE"];
const roles = ["Prioridad", "STOP", "Ceda", "Semáforo"];
export function JunctionEditor({
  i,
  net,
  apply,
}: {
  i: number;
  net: Net;
  apply: (n: Net, price: number) => void;
}) {
  const incoming = arms(net, i);
  if (
    incoming.length < 2 ||
    (net[i]?.length ?? 0) < 3 ||
    net[i].some((e) => e.ring || isMotorway(e.type))
  )
    return null;
  return (
    <details className="safety-card" open>
      <summary>
        <Shield size={16} /> Prioridades del cruce
      </summary>
      <p>
        Configura cada acceso de entrada. Prioridad = paso preferente; ceda =
        paso si está libre; STOP = parada completa.
      </p>
      {incoming.map(({ from, edge }) => (
        <div key={from} className="junction-arm">
          <b>
            {arrows[side(i, from)]} · {names[edge.type]}
          </b>
          <div className="row wrap">
            {roles.slice(0, 3).map((label, k) => (
              <button
                key={k}
                className={edge.approach === k ? "active" : ""}
                onClick={() => {
                  const p = configureJunction(net, i, from, k);
                  apply(p.next, p.total);
                }}
              >
                {label}
              </button>
            ))}
            <small>
              {edge.approach < 0 ? "Reglas anteriores" : roles[edge.approach]}
            </small>
          </div>
        </div>
      ))}
      <button
        disabled={incoming.some((a) => a.edge.type === 15)}
        className={incoming.every((a) => a.edge.approach === 3) ? "active" : ""}
        onClick={() => {
          const p = configureJunction(net, i, incoming[0].from, 3);
          apply(p.next, p.total);
        }}
      >
        Semáforo adaptativo en todo el cruce
      </button>
      <small>Al elegir un semáforo todos los accesos quedan coordinados.</small>
    </details>
  );
}
export function RoadSafety({
  i,
  e,
  w,
  net,
  o,
  apply,
  preview,
}: {
  i: number;
  e: Edge;
  w: World;
  net: Net;
  o: Ops;
  apply: (p: Partial<Edge>) => void;
  preview: (n: Net, cost: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const m = o.stats[i + "-" + e.to],
    stat = m ? observations(m) : null;
  const urban = urbanSegment(urbanTiles(w),i,e.to);
  const review = audit(w, net, i, e, m, o.weather, urban);
  const local = e.lanes > 0 && ![6, 8, 9, 12, 13, 15, 24].includes(e.type);
  const motor = e.lanes > 0 && ![8, 9].includes(e.type);
  const load = m?.lanes.reduce((sum, n) => sum + n, 0) ?? 0;
  const install = (changes: EquipmentPatch) => {
    const plan = equip(net, i, e.to, changes);
    setError(plan.error);
    if (!plan.error) preview(plan.next, plan.total);
  };
  const pointed = w.cities.find((city) => city.i === e.guideTo);
  const cities = w.cities
    .filter((city) => city.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => dist(i % layer, a.i) - dist(i % layer, b.i));
  return (
    <details className="safety-card" open>
      <summary>
        <Gauge size={16} /> Seguridad vial
      </summary>
      <div className="quick-metrics">
        <span>
          <small>Límite</small>
          <b>{posted(e, 0, o.weather, load)} km/h</b>
        </span>
        <span>
          <small>Media real</small>
          <b>{stat?.count ? Math.round(stat.mean) + " km/h" : "—"}</b>
        </span>
        <span>
          <small>Excesos</small>
          <b>{stat?.count ? Math.round(stat.excess) + "%" : "—"}</b>
        </span>
      </div>
      <small>
        {m?.accidents ?? 0} accidentes registrados · {stat?.count ?? 0} muestras
        de vehículos · Visibilidad {Math.round(review.visibility * 100)}%
      </small>
      {motor && (
        <>
          <small>
            Seguridad nominal: <b>{roadSafetyGrade(e.type)}</b> ·{" "}
            {roadProfile(e.type).description}
          </small>
          <div className="quick-metrics">
            <span>
              <small>Capacidad por sentido</small>
              <b>{review.traffic.capacity} veh/día</b>
            </span>
            <span>
              <small>Ritmo reciente</small>
              <b>
                {m?.speedSamples
                  ? Math.round(review.traffic.daily) + " veh/día"
                  : "—"}
              </b>
            </span>
            <span>
              <small>Saturación</small>
              <b>
                {m?.speedSamples
                  ? Math.round(review.traffic.ratio * 100) + "%"
                  : "—"}
              </b>
            </span>
          </div>
          {review.traffic.penalty > 1.1 && (
            <small className="warning" role="status">
              Tráfico por encima de la capacidad: el riesgo por vehículo se
              multiplica por {review.traffic.penalty.toFixed(1)}. Mejorar la vía
              o crear una alternativa puede reducir accidentes.
            </small>
          )}
          <small>
            Capacidad y riesgo: valores del juego. Ritmo extrapolado de los
            pasos recientes; la saturación también incorpora ocupación y colas.
          </small>
        </>
      )}
      {local && (
        <>
          <label>
            Zona escolar · máximo 30
            <input
              type="checkbox"
              checked={!!e.school}
              onChange={() => apply({ school: !e.school })}
            />
          </label>
          <label>
            Paso de peatones elevado · 20 km/h
            <input
              type="checkbox"
              checked={!!e.raised}
              disabled={
                e.overpass || !!net[e.to]?.find((b) => b.to === i)?.overpass
              }
              onChange={() =>
                apply({
                  raised: !e.raised,
                  cross: e.raised ? e.cross : true,
                  overpass: false,
                })
              }
            />
          </label>
        </>
      )}
      {motor && (
        <details className="equipment-options">
          <summary>Equipamiento de la vía</summary>
          <small>
            Las protecciones y pasarelas se instalan en ambos sentidos; señales
            por sentido.
          </small>
          <label>
            Mediana ·{" "}
            {e.median ? "Instalada" : equipmentCosts.median + " monedas"}
            <input
              type="checkbox"
              checked={e.median}
              disabled={isMotorway(e.type)}
              onChange={() => install({ median: !e.median })}
            />
          </label>
          <label>
            Guardarraíl ·{" "}
            {e.guardrail ? "Instalado" : equipmentCosts.guardrail + " monedas"}
            <input
              type="checkbox"
              checked={!!e.guardrail}
              onChange={() => install({ guardrail: !e.guardrail })}
            />
          </label>
          <small>
            Mediana y guardarraíles reducen el riesgo simulado. No bloquean el
            acceso local.
          </small>
          {local && e.type !== 11 && (
            <label>
              Pasarela peatonal a desnivel ·{" "}
              {e.overpass ? "Instalada" : equipmentCosts.overpass + " monedas"}
              <input
                type="checkbox"
                checked={!!e.overpass}
                onChange={() => install({ overpass: !e.overpass })}
              />
            </label>
          )}
          <b>Límite variable</b>
          <small>
            {e.variableLimit
              ? "Panel instalado"
              : equipmentCosts.variable + " monedas"}{" "}
            · reduce el máximo anunciado con lluvia, niebla y/o densidad de
            tráfico.
          </small>
          <div className="row wrap">
            {["Fijo", "Meteorología", "Meteo y densidad"].map((label, k) => (
              <button
                key={k}
                className={(e.variableLimit ?? 0) === k ? "active" : ""}
                onClick={() => install({ variableLimit: k })}
              >
                {label}
              </button>
            ))}
          </div>
          <details>
            <summary>
              Panel de dirección · {pointed?.name ?? "Sin destino"}
            </summary>
            <small>
              {equipmentCosts.direction} monedas al instalar; orienta viajes
              hacia la ciudad indicada sin alterar la velocidad física.
            </small>
            <input
              aria-label="Buscar destino del panel"
              placeholder="Buscar localidad"
              value={query}
              onChange={(v) => setQuery(v.target.value)}
            />
            {cities.length > 12 && (
              <small>
                Mostrando las 12 localidades más próximas de {cities.length};
                usa la búsqueda para elegir otras.
              </small>
            )}
            <div className="row wrap">
              {cities.slice(0, 12).map((city) => (
                <button
                  key={city.i}
                  className={city.i === e.guideTo ? "active" : ""}
                  onClick={() => install({ guideTo: city.i })}
                >
                  {city.name}
                </button>
              ))}
              <button
                onClick={() => install({ guideTo: -1 })}
                disabled={(e.guideTo ?? -1) < 0}
              >
                Retirar panel
              </button>
            </div>
          </details>
          {error && <small role="alert">{error}</small>}
        </details>
      )}
      <b>Auditoría de seguridad</b>
      <small>
        Índice estimado del modelo de juego: {review.risk.toFixed(1)}. No es una
        predicción de accidentes reales.
      </small>
      {review.options.length ? (
        review.options.map((a) => (
          <button
            className="audit-option"
            key={a.label}
            onClick={() => apply(a.patch)}
          >
            {a.label}
            <small>
              −{a.saving}% riesgo estimado · {a.cost} monedas · ahorro teórico
              proporcional: {Math.round((a.saving * c.accidentLoss[0]) / 100)}{" "}
              monedas sobre el coste de un accidente leve
            </small>
          </button>
        ))
      ) : (
        <small>No hay recomendaciones adicionales para este tramo.</small>
      )}
    </details>
  );
}
export function SafetyStats({ o, free }: { o: Ops; free: boolean }) {
  const a = o.safety,
    rate =
      a.weeklyExposure >= 100
        ? (1000 * a.weeklyCrashes) / a.weeklyExposure
        : undefined;
  return (
    <div className="safety-card safety-overview">
      <h3>Seguridad vial</h3>
      <div className="quick-metrics">
        <span>
          <small>Accidentes</small>
          <b>{a.accidents}</b>
        </span>
        <span>
          <small>Pérdidas directas</small>
          <b>
            {free ? "≈ " : ""}
            {a.losses.toLocaleString("es-ES")}
          </b>
        </span>
        <span>
          <small>Esta semana</small>
          <b>{a.weeklyCrashes}</b>
        </span>
      </div>
      <small>
        Accidentes por 1.000 vehículos-segundo:{" "}
        {rate === undefined ? "recogiendo datos" : rate.toFixed(2)}
      </small>
      {!free && (
        <small>
          {a.previousRate >= 0
            ? "Objetivo semanal ≤ " +
              (a.previousRate * 0.8).toFixed(2) +
              " · +" +
              c.safetyBonus +
              " monedas"
            : "Primera semana: establecer referencia con al menos 100 muestras."}{" "}
          · Bonificaciones: {a.bonus}
        </small>
      )}
    </div>
  );
}
