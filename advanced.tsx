import { isMotorway } from "./config.ts";
import { useMemo, useState } from "react";
import { workDetour } from "./construction";
import {
  Activity,
  Ambulance,
  ArrowLeftRight,
  CircleDashed,
  Construction,
  Monitor,
  Shield,
  CloudRain,
} from "lucide-react";
import { cfg as c, vehicles } from "./config";
import { key, pair, ring, segment, updatePair } from "./mobility";
import type { Edge, Net } from "./roads";
import type { Command, Ops } from "./operations";
export const titles = ["Accidente leve", "Accidente grave", "Obras"];
type Send = (cmd: Command) => void;
export function Environment({
  o,
  free,
  send,
}: {
  o: Ops;
  free: boolean;
  send: Send;
}) {
  return (
    <>
      <label>
        Mantenimiento automático
        <input
          type="checkbox"
          checked={o.autoRepair}
          onChange={() => send({ action: "auto", value: +!o.autoRepair })}
        />
      </label>
      {o.autoRepair && (
        <small>
          Al {c.repairAt}% de desgaste · {c.repair} por reparación nocturna
        </small>
      )}
      <b>Frecuencia meteorológica</b>
      <div className="row">
        {[0.5, 1, 1.5].map((n, k) => (
          <button
            key={k}
            className={o.frequency === n ? "active" : ""}
            onClick={() => send({ action: "frequency", value: n })}
          >
            {["Baja", "Normal", "Alta"][k]}
          </button>
        ))}
      </div>
      {free && (
        <>
          <b>Tiempo</b>
          <div className="row wrap">
            {["Auto", "Despejado", "Lluvia", "Niebla"].map((l, k) => (
              <button
                key={l}
                className={o.weatherMode === k - 1 ? "active" : ""}
                onClick={() => send({ action: "weather", value: k - 1 })}
              >
                {k === 2 && <CloudRain size={15} />}
                {l}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
export function CirclePreview({
  diameter,
  lanes,
}: {
  diameter: number;
  lanes: number;
}) {
  return (
    <svg viewBox="0 0 96 62" width="94" height="62">
      <path d="M2 31H94M48 0V62" stroke="#516276" strokeWidth="12" />
      <circle
        cx="48"
        cy="31"
        r={13 + diameter * 4}
        stroke="#516276"
        strokeWidth={lanes === 2 ? 14 : 9}
        fill="#89c96c"
      />
      {lanes === 2 && (
        <circle
          cx="48"
          cy="31"
          r={13 + diameter * 4}
          stroke="#fff"
          strokeDasharray="4 3"
          fill="none"
        />
      )}
      <path d="M52 4l-7 5 7 4M43 49l7 4-7 4" fill="white" />
    </svg>
  );
}
export function Advanced({
  i,
  e,
  net,
  o,
  t,
  free,
  send,
  preview,
  zone,
}: {
  i: number;
  e: Edge;
  net: Net;
  o: Ops;
  t: number;
  free: boolean;
  send: Send;
  preview: (n: Net, price: number) => void;
  zone: () => void;
}) {
  const j = e.to,
    b = net[j].find((x) => x.to === i)!,
    m = o.stats[key(i, j)],
    back = o.stats[key(j, i)],
    ev =
      o.incidents.find(
        (a) => a.project !== undefined && pair(a.i, a.j) === pair(i, j),
      ) ?? o.incidents.find((a) => pair(a.i, a.j) === pair(i, j));
  const activeKey = o.incidents
    .filter((e) => e.start <= t && t < e.end)
    .map((e) => `${e.id}:${e.closed}`)
    .join(",");
  const detour = useMemo(
    () => (ev && ev.kind === 2 ? workDetour(net, o.incidents, t, i, j) : []),
    [net, i, j, ev?.id, activeKey],
  );
  const [whole, batch] = useState(false),
    [lane, pick] = useState(0),
    [size, setSize] = useState(e.diameter),
    [count, setCount] = useState(e.ring || 1),
    [start, h1] = useState(e.startHour),
    [end, h2] = useState(e.endHour),
    [work, setWork] = useState(1);
  const links = whole ? segment(net, i, j) : [[i, j]],
    r = ring(net, i, count, size);
  const edit = (a: Partial<Edge>, rev?: Partial<Edge>) => {
    let plan = updatePair(net, links, a, rev);
    preview(plan.next, plan.total);
  };
  const n = m?.lanes.reduce((a, b) => a + b, 0) || 0;
  const list = (a: Edge, nums: number[] = []) =>
    Array.from(
      {
        length:
          a.lanes +
          Number(!!a.aux) +
          Number(
            a.rev && o.directions[pair(i, j)]?.owner === (a === e ? i : j),
          ),
      },
      (_, k) => nums[k] || 0,
    ).join(" · ") || "Sin circulación";
  const array = (values: number[], value: number) => {
    let next = values.slice();
    next[lane] = value;
    return next;
  };
  const color = (x: boolean) => (x ? "active" : "");
  const act = (action: string, value = 0) => send({ action, value, i, j });
  return (
    <div className="advanced">
      {ev && (
        <div className="warning">
          <b>
            {ev.project !== undefined
              ? "Obra de construcción"
              : titles[ev.kind]}{" "}
            · {Math.ceil((ev.start > t ? ev.start : ev.end) - t)} s{" "}
            {ev.start > t ? "para iniciar" : "restantes"}
          </b>
          <small>
            {ev.closed >= e.lanes ? "Cierre completo" : "Carril 1 cerrado"} ·{" "}
            {m?.queue || 0} en cola
          </small>
          {ev.kind === 2 && (
            <small>
              {detour.length > 1
                ? `Desvío disponible · ${detour.length - 1} tramos. La circulación se redirige automáticamente.`
                : "Sin ruta alternativa. Los vehículos esperarán a la apertura si no queda un carril libre."}
            </small>
          )}
          {ev.kind !== 2 && (
            <small>
              {ev.cause ?? "Accidente"} · pérdida directa {ev.loss ?? 0} monedas
            </small>
          )}
          {ev.kind !== 2 && (
            <small>
              {ev.arrived.length
                ? ev.arrived
                    .map((v) => ["Policía", "Ambulancia", "Grúa"][v - 6])
                    .join(" · ")
                : "Esperando asistencia"}
            </small>
          )}
          {free && (
            <button
              onClick={() =>
                act(ev.project !== undefined ? "finishConstruction" : "clear")
              }
            >
              {ev.project !== undefined
                ? "Completar obra (modo libre)"
                : "Retirar incidencia"}
            </button>
          )}
        </div>
      )}
      <details>
        <summary>
          <Activity />
          Tráfico y estado
        </summary>
        {Object.entries({
          "Salida por carril": list(e, m?.lanes),
          "Entrada por carril": list(b, back?.lanes),
          "Vehículos hoy": m?.flow || 0,
          "Días anteriores": m?.history.join(" · ") || "Sin registros",
          "Media / límite":
            (n ? Math.round(m.sum / n) : "–") + " / " + e.speed + " km/h",
          "Espera acumulada": (m?.wait || 0) + " s",
          Cola: m?.queue || 0,
          Ocupación:
            Math.min(
              100,
              Math.round((n * c.gap * 100) / Math.max(1, e.lanes)),
            ) + " %",
          Accidentes: (m?.accidents || 0) + (back?.accidents || 0),
          Conservación: (100 - (m?.wear || 0)).toFixed(1) + " %",
          "Mantenimiento semanal": ((e.paid + b.paid) * c.maintenance).toFixed(
            2,
          ),
        }).map(([label, v]) => (
          <label key={label}>
            {label}
            <b>{v}</b>
          </label>
        ))}
      </details>
      <details>
        <summary>
          <ArrowLeftRight />
          Carriles y adelantamiento
        </summary>
        <label>
          Tramo completo ({segment(net, i, j).length})
          <input
            type="checkbox"
            checked={whole}
            onChange={() => batch(!whole)}
          />
        </label>
        {[3, 5, 17, 18, 19, 21, 22, 23].includes(e.type) && (
          <div className="row">
            {[
              [1, 1],
              [2, 1],
              [1, 2],
              [2, 2],
            ].map(([a, d]) => (
              <button
                key={a + "-" + d}
                className={color(e.lanes === a && b.lanes === d && !e.rev)}
                onClick={() => {
                  pick(0);
                  edit(
                    { lanes: a, rev: false, climb: false },
                    { lanes: d, rev: false, climb: false },
                  );
                }}
              >
                {a}+{d}
              </button>
            ))}
          </div>
        )}
        {[3, 5, 6, 17, 18, 19, 21, 22, 23, 24].includes(e.type) && (
          <div className="row">
            <button
              className={color(!e.passing)}
              onClick={() => edit({ passing: false }, { passing: false })}
            >
              Continua
            </button>
            <button
              className={color(e.passing)}
              onClick={() => edit({ passing: true }, { passing: true })}
            >
              Discontinua
            </button>
          </div>
        )}
        <div className="row wrap">
          {Array.from({ length: e.lanes }, (_, k) => (
            <button
              key={k}
              className={color(k === lane)}
              onClick={() => pick(k)}
            >
              Carril {k + 1}
            </button>
          ))}
        </div>
        {lane < e.lanes && (
          <>
            <label>
              Límite propio · {e.limits[lane] || e.speed}
              <input
                type="range"
                min="5"
                max={e.speed}
                step="5"
                value={e.limits[lane] || e.speed}
                onChange={(a) =>
                  edit({ limits: array(e.limits, +a.target.value) })
                }
              />
            </label>
            <div className="row wrap">
              {vehicles.slice(0, 5).map((v, k) => (
                <button
                  key={k}
                  disabled={!(e.mask & (1 << k))}
                  className={color(
                    !!((e.allowed[lane] ?? 63) & e.mask & (1 << k)),
                  )}
                  onClick={() =>
                    edit({
                      allowed: array(
                        e.allowed,
                        (e.allowed[lane] ?? 63) ^ (1 << k),
                      ),
                    })
                  }
                >
                  {v}
                </button>
              ))}
            </div>
            <small>Salidas permitidas al final del carril</small>
            <div className="row wrap">
              {["E", "SE", "SO", "O", "NO", "NE"].map((v, k) => (
                <button
                  key={k}
                  className={color(!!((e.exits[lane] ?? 63) & (1 << k)))}
                  onClick={() =>
                    edit({
                      exits: array(e.exits, (e.exits[lane] ?? 63) ^ (1 << k)),
                    })
                  }
                >
                  {v}
                </button>
              ))}
            </div>
          </>
        )}
        {e.type === 5 && (
          <>
            <b>Carril central reversible</b>
            <small>
              Salida en la franja elegida y entrada el resto del día.
            </small>
            <label>
              Desde {start} h
              <input
                type="range"
                min={0}
                max={23}
                value={start}
                onChange={(a) => h1(+a.target.value)}
              />
            </label>
            <label>
              Hasta {end} h
              <input
                type="range"
                min={0}
                max={23}
                value={end}
                onChange={(a) => h2(+a.target.value)}
              />
            </label>
            {e.rev && (
              <>
                <small>
                  {o.directions[pair(i, j)]?.until
                    ? "Vaciando carril"
                    : o.directions[pair(i, j)]?.owner === i
                      ? "Salida activa"
                      : "Entrada activa"}
                </small>
                <button
                  disabled={start === end}
                  onClick={() =>
                    edit(
                      { startHour: start, endHour: end, forward: true },
                      { startHour: start, endHour: end, forward: false },
                    )
                  }
                >
                  Aplicar horario
                </button>
              </>
            )}
            <button
              disabled={start === end && !e.rev}
              onClick={() => {
                let p = {
                  rev: !e.rev,
                  lanes: 1,
                  startHour: start,
                  endHour: end,
                  passing: false,
                };
                edit({ ...p, forward: true }, { ...p, forward: false });
              }}
            >
              {e.rev ? "Retirar reversible" : "Instalar reversible"}
            </button>
          </>
        )}
      </details>
      {!isMotorway(e.type) && (
        <details>
          <summary>
            <CircleDashed />
            Rotonda
          </summary>
          <div className="row">
            <CirclePreview lanes={count} diameter={size} />
            <button onClick={() => setCount(3 - count)}>
              {count} carril{count === 2 ? "es" : ""}
            </button>
            <button onClick={() => setSize(3 - size)}>
              {size === 1 ? "Compacta" : "Grande"}
            </button>
          </div>
          {r.error ? (
            <small>{r.error}</small>
          ) : (
            <div className="row">
              <button onClick={() => preview(r.next, r.total)}>
                Aplicar · {r.total}
              </button>
              {!!e.ring && (
                <button onClick={() => preview(ring(net, i, 0, 1).next, 0)}>
                  Quitar
                </button>
              )}
            </div>
          )}
        </details>
      )}
      <details>
        <summary>
          <Monitor />
          Panel electrónico
        </summary>
        <div className="row wrap">
          {["Sin panel", "Automático", "Desviar tráfico"].map((l, k) => (
            <button
              key={k}
              className={color(e.panel === k)}
              onClick={() => edit({ panel: k })}
            >
              {l}
            </button>
          ))}
        </div>
        {!!e.panel && (
          <small>
            {ev || o.panels[key(i, j)] === 2
              ? "Incidencia · desvío"
              : e.panel === 2
                ? "Ruta alternativa recomendada"
                : o.panels[key(i, j)] === 1
                  ? "Congestión · desvío"
                  : "Circulación normal"}
          </small>
        )}
      </details>
      <details>
        <summary>
          <Construction />
          Conservación y obras
        </summary>
        {ev ? (
          <small>Ya hay una intervención en el tramo.</small>
        ) : (
          <>
            <div className="row">
              {["Un carril", "Toda la vía"].map((l, k) => (
                <button
                  key={k}
                  className={color(work === k + 1)}
                  onClick={() => setWork(k + 1)}
                >
                  {l}
                </button>
              ))}
            </div>
            <small>
              {work === 2 || e.lanes === 1
                ? "Salida cerrada"
                : "Salida reducida a un carril"}{" "}
              · {c.workSeconds} s · {c.repair * work} monedas
            </small>
            <div className="row">
              <button onClick={() => act("work", work)}>Reparar</button>
              <button onClick={() => act("later", work)}>A medianoche</button>
            </div>
          </>
        )}
      </details>
      {free && !ev && (
        <details>
          <summary>
            <Ambulance />
            Provocar accidente
          </summary>
          <div className="row">
            <button onClick={() => act("incident", 1)}>Leve</button>
            <button onClick={() => act("incident", 2)}>Grave</button>
          </div>
        </details>
      )}
      <button className="zones" onClick={zone}>
        <Shield size={16} />
        Definir zona urbana
      </button>
    </div>
  );
}
