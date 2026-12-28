import { useEffect, useMemo, useState } from "react";
import {
  X,
  RotateCw,
  FlipHorizontal,
  Plus,
  Minus,
  Check,
  Brush,
  Route,
  Milestone,
} from "lucide-react";
import { cfg, vehicles, names } from "./config";
import { type World } from "./world";
import type { Net } from "./roads";
import {
  editBatch,
  fields,
  selected,
  selection,
  type Selection,
} from "./batch";
import {
  design,
  prefab,
  titles,
  type Layout,
  type Preview,
  type Link,
} from "./interchanges";
import { pair } from "./mobility";
import type { Ops } from "./operations";
type Common = {
  net: Net;
  budget: number;
  commit: (n: Net, price: number) => void;
  close: () => void;
  paint: (p: Preview | null) => void;
};
function Diagram({ params }: { params: Layout }) {
  const { parts, rings, extent } = design(params);
  const point = ([x, y]: number[]) => [x + y * 0.5, y * 0.866];
  return (
    <svg
      viewBox={[-extent * 1.55, -extent - 1, extent * 3.1, extent * 2 + 2].join(
        " ",
      )}
      width="110"
      height="56"
    >
      <g
        transform={
          "rotate(" +
          params.rotation * 60 +
          ") scale(1 " +
          (params.flip ? -1 : 1) +
          ")"
        }
      >
        {parts.map(({ points, type }, i) => (
          <polyline
            key={i}
            points={points.map((c) => point(c).join(",")).join(" ")}
            fill="none"
            stroke={
              type === 15 ? "#ee9736" : type === 6 ? "#395471" : "#7a92a4"
            }
            strokeWidth={extent * (type === 15 ? 0.085 : 0.14)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {rings.map((p, k) => (
          <circle
            key={k}
            cx={point(p)[0]}
            cy={point(p)[1]}
            r={extent * 0.14}
            fill="#bce283"
            stroke="#324960"
            strokeWidth={extent * 0.09}
          />
        ))}
      </g>
    </svg>
  );
}
export function Catalog({
  net,
  budget,
  commit,
  close,
  paint,
  w,
  center,
  params,
  setParams,
  selectRoads,
}: Common & {
  w: World;
  center: number;
  params: Layout;
  setParams: (v: Layout) => void;
  selectRoads: (road: number) => void;
}) {
  const plan = useMemo(
    () => (center < 0 ? null : prefab(w, net, center, params)),
    [net, center, params, w],
  );
  useEffect(() => {
    paint(plan?.preview ?? null);
    return () => paint(null);
  }, [plan]);
  function set(p: Partial<Layout>) {
    setParams({ ...params, ...p });
  }
  return (
    <section className="roads toolbox">
      <header>
        Predefinidas · Enlaces de autovía
        <button onClick={close}>
          <X />
        </button>
      </header>
      <div className="categories">
        <button onClick={() => selectRoads(20)}>Carreteras</button>
        <button onClick={() => selectRoads(8)}>Estructuras</button>
        <button className="chosen">Predefinidas</button>
      </div>
      <div
        className="cards catalog"
        onWheel={(e) => (e.currentTarget.scrollLeft += e.deltaY)}
      >
        {titles.map((title, kind) => {
          const p = { ...params, kind },
            d = design(p),
            cost = d.parts.reduce(
              (n, a) =>
                n +
                (a.points.length - 1) * cfg.price[a.type] +
                (a.upper
                  ? (a.type === 15 ? a.points.length - 1 : kind === 6 ? 2 : 4) *
                    cfg.price[13]
                  : 0),
              d.rings.length * cfg.price[14] +
                d.arms.length * cfg.extra +
                cfg.price[6],
            );
          return (
            <button
              key={title}
              className={kind === params.kind ? "chosen" : ""}
              onClick={() => set({ kind })}
            >
              <Diagram params={p} />
              {title}
              <small>
                ≈ {cost.toLocaleString("es")} · {2 * d.extent + 1} hex
              </small>
            </button>
          );
        })}
      </div>
      <div className="row">
        <button
          title="Rotar 60°"
          onClick={() => set({ rotation: (params.rotation + 1) % 6 })}
        >
          <RotateCw />
          {params.rotation * 60}°
        </button>
        <button
          title="Invertir"
          className={params.flip ? "chosen" : ""}
          onClick={() => set({ flip: !params.flip })}
        >
          <FlipHorizontal />
        </button>
        <button
          title="Reducir"
          disabled={!params.size}
          onClick={() => set({ size: params.size - 1 })}
        >
          <Minus />
        </button>
        {["S", "M", "L"][params.size]}
        <button
          title="Ampliar"
          disabled={params.size === 2}
          onClick={() => set({ size: params.size + 1 })}
        >
          <Plus />
        </button>
        {plan && (
          <button
            className="active"
            disabled={!!plan.error || plan.total > budget}
            onClick={() => commit(plan.next, plan.total)}
          >
            <Check />
            {plan.total}
          </button>
        )}
      </div>
      <small>
        {!plan
          ? "Toca el mapa o una autovía para encajar el enlace."
          : plan.error ||
            (plan.total > budget
              ? "Presupuesto insuficiente"
              : plan.ramps.length +
                " rampas · " +
                plan.preview.remove.length +
                " sustituciones · " +
                plan.movements.length +
                " recorridos validados")}
      </small>
    </section>
  );
}
const choices = [
  [],
  ["Continua", "Discontinua"],
  ["", "1", "2"],
  ["Ambos", "Solo ida", "Solo vuelta"],
  ["Prohibir", "Permitir"],
  ["Libre", "STOP", "Ceda", "Semáforo"],
  ["Prohibir", "Permitir"],
  ["Ahora", "Medianoche"],
  [...[2, 3, 5, 19, 20, 21, 22, 23, 25].map((i) => names[i])],
];
export function Batch({
  w,
  net,
  budget,
  commit,
  close,
  paint,
  s,
  set,
  work,
  closure,
  ops,
}: Common & {
  w: World;
  s: Selection;
  set: (s: Selection) => void;
  work: (links: Link[], later: boolean) => void;
  closure: (links: Link[], closed: boolean) => void;
  ops: Ops;
}) {
  const [field, fieldSet] = useState(0),
    [value, val] = useState(70),
    [dir, way] = useState(0),
    [bit, pick] = useState(0);
  const links = useMemo(() => selected(s), [s]);
  const plan = useMemo(
    () => editBatch(net, links, dir, field, value, bit, w),
    [net, links, dir, field, value, bit, w],
  );
  useEffect(() => {
    paint({ links, bad: [], remove: [], rounds: [] });
    return () => paint(null);
  }, [links]);
  const error =
    s.error ||
    plan.error ||
    (plan.total > budget
      ? "Presupuesto insuficiente"
      : field === 7 &&
          links.some((l) =>
            ops.incidents.some((a) => pair(...l) === pair(a.i, a.j)),
          )
        ? "Hay incidencias en la selección."
        : "");
  const variant = (flag: boolean) => (flag ? "chosen" : "");
  const reset = () => set({ ...selection(), mode: s.mode, level: s.level });
  return (
    <section className="roads toolbox">
      <header>
        Editar tramos
        <button onClick={close}>
          <X />
        </button>
      </header>
      <div className="row methods">
        {[Route, Brush, Milestone].map((Icon, k) => (
          <button
            key={k}
            className={variant(s.mode === k)}
            onClick={() =>
              set({ ...s, mode: k, anchor: -1, links, options: [], error: "" })
            }
          >
            <Icon />
            {["Tramo", "Pincel", "Completa"][k]}
          </button>
        ))}
        <button
          title="Añadir o quitar"
          onClick={() =>
            set({ ...s, remove: !s.remove, anchor: -1, links, options: [] })
          }
        >
          {s.remove ? <Minus /> : <Plus />}
        </button>
        <button onClick={reset}>Limpiar</button>
      </div>
      <div className="row">
        <button
          onClick={() => set({ ...s, anchor: -1, level: (s.level + 1) % 3 })}
        >
          {["Suelo", "Túnel", "Elevada"][s.level]}
        </button>
        <small>
          {s.remove ? "Quitar · " : "Añadir · "}
          {s.mode === 1
            ? "Arrastra sobre las vías"
            : s.mode === 2
              ? "Toca un tramo sin cruce"
              : s.anchor < 0
                ? "Elige el inicio"
                : "Elige el final"}
        </small>
        {s.options.length > 1 && (
          <button
            onClick={() =>
              set({ ...s, option: (s.option + 1) % s.options.length })
            }
          >
            Ruta {s.option + 1}/{s.options.length}
          </button>
        )}
      </div>
      {!!links.length && (
        <>
          <div className="row closure-batch">
            <button disabled={links.every(l=>ops.manualClosures[pair(...l)])} onClick={()=>{closure(links,true);reset();}}>
              Cortar selección
            </button>
            <button disabled={links.every(l=>!ops.manualClosures[pair(...l)])} onClick={()=>{closure(links,false);reset();}}>
              Reabrir selección
            </button>
          </div>
          <small>Cierre temporal de los {links.length} tramos, en ambos sentidos. No demuele ni elimina obras o incidencias.</small>
          <div className="categories">
            {fields.map((l, k) => (
              <button
                key={l}
                className={variant(field === k)}
                onClick={() => {
                  fieldSet(k);
                  val([70, 1, 2, 0, 0, 0, 0, 0, 0][k]);
                  pick(0);
                }}
              >
                {l}
              </button>
            ))}
          </div>
          {field !== 3 && field !== 7 && field !== 8 && (
            <div className="row">
              {["Ambos", "Ida", "Vuelta"].map((l, k) => (
                <button
                  key={l}
                  className={variant(dir === k)}
                  onClick={() => way(k)}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          {(field === 4 || field === 6) && (
            <div className="row wrap">
              {(field === 4
                ? vehicles
                : ["E", "SE", "SO", "O", "NO", "NE"]
              ).map((l, k) => (
                <button
                  key={l}
                  className={variant(bit === k)}
                  onClick={() => pick(k)}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          <div className="row">
            {field === 0 ? (
              <>
                <input
                  aria-label="Límite"
                  type="range"
                  min="5"
                  max="130"
                  step="5"
                  value={value}
                  onChange={(a) => val(+a.target.value)}
                />
                {value} km/h
              </>
            ) : (
              (field === 8
                ? [4, 5, 8, 0, 3, 6, 7]
                : choices[field].map((_, k) => k)
              ).map(
                (k) =>
                  choices[field][k] && (
                    <button
                      key={k}
                      className={variant(value === k)}
                      onClick={() => val(k)}
                    >
                      {choices[field][k]}
                    </button>
                  ),
              )
            )}
            <button
              className="active"
              disabled={!!error}
              onClick={() => {
                if (field === 7) work(links, !!value);
                else commit(plan.next, plan.total);
                reset();
              }}
            >
              <Check />
              {plan.total}
            </button>
          </div>
          <small>
            {(links.length * cfg.km).toFixed(1)} km ·{" "}
            {field === 7 ? "Reparación" : plan.current} →{" "}
            {field === 0 ? value + " km/h" : choices[field][value]}
          </small>
        </>
      )}
      {error && <small className="danger">{error}</small>}
    </section>
  );
}
