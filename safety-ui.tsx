import { useEffect, useRef } from "react";
import { Check, X, Shield, Gauge } from "lucide-react";
import { cfg as c, names } from "./config";
import type { Board } from "./board";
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
        innerWidth,
        innerHeight,
      ].join();
      if (box.current && signature !== last) {
        last = signature;
        const [u, v] = xy(anchor);
        const x = (u - board.left) * board.z,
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
  }, [anchor, board, canBuild, cost, title, length, speed]);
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
      {!canBuild && <small>Presupuesto insuficiente</small>}
      <div className="row">
        <button onClick={cancel} aria-label="Cancelar construcción">
          <X size={18} />
        </button>
        <button className="active" disabled={!canBuild} onClick={confirm}>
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
    net[i].some((e) => e.ring || e.type === 6)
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
}: {
  i: number;
  e: Edge;
  w: World;
  net: Net;
  o: Ops;
  apply: (p: Partial<Edge>) => void;
}) {
  const m = o.stats[i + "-" + e.to],
    stat = m ? observations(m) : null;
  const urban = w.cities.some(
    (city) =>
      dist(city.i, i % layer) <= c.radius ||
      dist(city.i, e.to % layer) <= c.radius,
  );
  const review = audit(w, net, i, e, m, o.weather, urban);
  const local = e.lanes > 0 && ![6, 8, 9, 12, 13, 15].includes(e.type);
  return (
    <details className="safety-card" open>
      <summary>
        <Gauge size={16} /> Seguridad vial
      </summary>
      <div className="quick-metrics">
        <span>
          <small>Límite</small>
          <b>{posted(e)} km/h</b>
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
