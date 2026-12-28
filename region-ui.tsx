import {
  Fuel,
  Warehouse,
  Coffee,
  MapPin,
  ArrowRight,
  Gauge,
  Route,
  X,
  ChartNoAxesCombined,
  House,
  Factory,
  Hospital,
  Target,
} from "lucide-react";
import {
  facilityNames,
  comparison,
  scenarioNames,
  type Facility,
  type Regional,
} from "./region";
import type { World } from "./world";
import type { Net } from "./roads";
import type { initial } from "./sim";
import { driverNames } from "./safety";
import {
  average,
  projectRewards,
  type Project,
  type TrafficMission,
} from "./development";
import { cfg as c, vehicles } from "./config";
export type Trip = {
  id: number;
  origin: number;
  destination: number;
  route: number[];
  v: number;
  speed: number;
  profile?: number;
  limit?: number;
};
const icons = [Fuel, Coffee, Warehouse, House, Factory, Hospital];
export const placeName = (w: World, r: Regional, i: number) =>
  w.cities.find((a) => a.i === i)?.name ??
  r.facilities.find((f) => f.i === i)?.name ??
  "Cruce";
export function FacilityCard({
  f,
  w,
  connect,
  focus,
}: {
  f: Facility;
  w: World;
  connect: () => void;
  focus: (i: number) => void;
}) {
  const Icon = icons[f.kind];
  return (
    <div className="region-card">
      <div className="region-card-title">
        <Icon />
        <div>
          <strong>{facilityNames[f.kind]}</strong>
          <small>{f.name}</small>
        </div>
      </div>
      <div className="row">
        <span className={f.connected ? "status-ok" : "status-warn"}>
          {f.connected ? "Conectada" : "Pendiente de conexión"}
        </span>
        <b>{f.visits} {f.kind===4?"entregas de camión":"visitas"}</b>
      </div>
      <p>
        {
          [
            "Atrae vehículos que viajan para repostar.",
            "Atrae vehículos que viajan para descansar.",
            "Genera viajes de mercancías y retorno de camiones.",
            "Los residentes salen a trabajar a la ciudad y regresan al barrio.",
            "Fuera del núcleo urbano, las empresas generan repartos y retornos de camiones solo con acceso legal en ambos sentidos.",
            "Recibe visitas de pacientes y sus vehículos vuelven después a la ciudad.",
          ][f.kind]
        }
      </p>
      <div className="row">
        <button onClick={() => focus(f.city)}>
          <MapPin />
          {w.cities.find((a) => a.i === f.city)?.name ?? "Ciudad próxima"}
        </button>
        <button className="active" onClick={connect}>
          <Route />
          Construir acceso
        </button>
      </div>
      {!f.connected && (
        <small>
          Necesita una conexión de ida y vuelta accesible desde una ciudad. Una
          autovía requiere su enlace correspondiente.
        </small>
      )}
    </div>
  );
}
export function CityCard({
  i,
  w,
  net,
  s,
  focus,
}: {
  i: number;
  w: World;
  net: Net;
  s: ReturnType<typeof initial>;
  focus: (i: number) => void;
}) {
  const town = w.cities.find((a) => a.i === i)!;
  const destinations = Object.entries(s.region.flows)
    .map(([k, n]) => ({ ids: k.split("-").map(Number), n }))
    .filter((v) => v.ids[0] === i)
    .sort((a, b) => b.n - a.n)
    .slice(0, 4);
  return (
    <div className="region-card">
      <div className="region-card-title">
        <MapPin />
        <strong>{town.name}</strong>
      </div>
      <div className="region-metrics">
        <span>
          <small>Población</small>
          <b>{town.pop.toLocaleString("es-ES")}</b>
        </span>
        <span>
          <small>Sin atender</small>
          <b>{s.unmet[i] ?? 0}</b>
        </span>
        <span>
          <small>Conexiones</small>
          <b>{net[i]?.length ?? 0}</b>
        </span>
      </div>
      <small>
        Tipo:{" "}
        {
          [
            "Residencial",
            "Comercial",
            "Industrial",
            "Educación y salud",
            "Logística",
          ][town.type]
        }{" "}
        ·{" "}
        {s.region.event?.city === i
          ? s.region.event.label
          : "Demanda según hora y población"}
      </small>
      {s.region.facilities.some((f) => f.city === i && f.kind >= 3) && (
        <>
          <h4>Desarrollo urbano</h4>
          {s.region.facilities
            .filter((f) => f.city === i && f.kind >= 3)
            .map((f) => (
              <button
                key={f.i}
                className="destination"
                onClick={() => focus(f.i)}
              >
                {facilityNames[f.kind]} ·{" "}
                {f.connected ? "Conectado" : "Sin acceso"} <MapPin size={14} />
              </button>
            ))}
        </>
      )}
      <h4>Principales destinos</h4>
      {destinations.length ? (
        destinations.map(({ ids, n }) => (
          <button
            className="destination"
            key={ids[1]}
            onClick={() => focus(ids[1])}
          >
            {placeName(w, s.region, ids[1])}
            <b>{n}</b>
            <ArrowRight size={14} />
          </button>
        ))
      ) : (
        <small>Aún no hay viajes completados desde esta ciudad.</small>
      )}
    </div>
  );
}
export function TripCard({
  trip,
  w,
  r,
  close,
  focus,
}: {
  trip: Trip;
  w: World;
  r: Regional;
  close: () => void;
  focus: (i: number) => void;
}) {
  return (
    <section className="inspector trip-card">
      <header>
        {vehicles[trip.v] ?? "Emergencias"} #{trip.id}
        <button onClick={close} aria-label="Cerrar vehículo">
          <X />
        </button>
      </header>
      <div className="region-card">
        <button className="destination" onClick={() => focus(trip.origin)}>
          <MapPin />
          {placeName(w, r, trip.origin)}
        </button>
        <button className="destination" onClick={() => focus(trip.destination)}>
          <ArrowRight />
          {placeName(w, r, trip.destination)}
        </button>
        <p>
          <Gauge size={16} /> {Math.round(trip.speed)} km/h ·{" "}
          {Math.max(0, trip.route.length - 1)} tramos restantes
        </p>
        {trip.limit !== undefined && (
          <p
            className={
              trip.speed > trip.limit + 1 ? "status-warn" : "status-ok"
            }
          >
            Límite {trip.limit} km/h ·{" "}
            {trip.speed > trip.limit + 1
              ? "Exceso de velocidad"
              : "Dentro del límite"}
            {trip.profile !== undefined
              ? " · " + driverNames[trip.profile]
              : ""}
          </p>
        )}
        <small>Ruta resaltada en turquesa.</small>
      </div>
    </section>
  );
}
export function RegionStats({
  s,
  capture,
  focusFacility,
  w,
  free,
}: {
  s: ReturnType<typeof initial>;
  capture: () => void;
  focusFacility: (i: number) => void;
  w: World;
  free: boolean;
}) {
  const r = s.region,
    b = r.baseline,
    a = r.comparison;
  const now = {
    time: s.time,
    done: s.done,
    delay: s.region.completedDelay,
    seconds: s.seconds,
    miss: s.miss,
  };
  const after = b ? comparison(b, a ?? now) : null;
  return (
    <div className="region-card">
      <div className="region-card-title">
        <ChartNoAxesCombined />
        <strong>Desarrollo regional</strong>
      </div>
      <div className="region-metrics">
        <span>
          <small>Servicios</small>
          <b>
            {r.facilities.filter((f) => f.connected).length}/
            {r.facilities.length}
          </b>
        </span>
        <span>
          <small>Visitas</small>
          <b>{r.servedFacilities}</b>
        </span>
        <span>
          <small>Peajes</small>
          <b>{r.tollIncome}</b>
        </span>
      </div>
      <Missions s={s} w={w} free={free} focus={focusFacility} />
      <h4>Infraestructuras</h4>
      {r.facilities.length ? (
        r.facilities.map((f) => (
          <button
            key={f.i}
            className="destination"
            onClick={() => focusFacility(f.i)}
          >
            <span>{f.name}</span>
            <small className={f.connected ? "status-ok" : "status-warn"}>
              {f.connected ? f.visits + " visitas" : "Sin acceso"}
            </small>
            <MapPin size={14} />
          </button>
        ))
      ) : (
        <small>
          Aparecerán nuevas instalaciones a medida que avance la partida.
        </small>
      )}
      {s.region.event && <p>{s.region.event.label} · demanda temporal</p>}
      <h4>Comparativa de tráfico antes / después</h4>
      <button onClick={capture}>
        {!b || a ? "Tomar nueva referencia" : "Capturar después"}
      </button>
      {b && (
        <>
          <small>
            Antes · {b.done} viajes acumulados ·{" "}
            {b.done ? (b.seconds / b.done).toFixed(1) : "—"} s / viaje
          </small>
          <small>
            {a ? "Después" : "En curso"} · {after?.trips ?? 0} viajes nuevos ·{" "}
            {after?.trips ? after.seconds.toFixed(1) : "—"} s / viaje ·{" "}
            {after?.missed ?? 0} sin atender
          </small>
        </>
      )}
      {r.scenario > 0 && (
        <p>
          <b>{scenarioNames[r.scenario]}</b> ·{" "}
          {r.scenarioWon
            ? "Completado +2.000"
            : r.scenario === 2
              ? r.deliveries + "/15 entregas"
              : r.scenario === 3
                ? "Atiende tres ciudades"
                : "Reduce el tiempo medio un 10 % (muestras de 10 viajes)"}
        </p>
      )}
    </div>
  );
}

function Missions({
  s,
  w,
  free,
  focus,
}: {
  s: ReturnType<typeof initial>;
  w: World;
  free: boolean;
  focus: (i: number) => void;
}) {
  const d = s.region.development;
  const reward = (project: Project) =>
    free ? "" : " · +" + projectRewards[project] + " monedas";
  const status = (project: Project) =>
    d.won.includes(project) ? "status-ok" : "";
  const city = (i: number) => w.cities.find((c) => c.i === i)?.name ?? "Ciudad";
  const hospital = s.region.facilities.find((f) => f.i === d.hospital);
  const served = s.region.facilities.filter(
    (f) => f.kind !== 5 && f.connected && f.visits >= 3,
  ).length;
  function traffic(project: "travel" | "congestion", m: TrafficMission | null) {
    const label =
      project === "travel"
        ? "Acortar viaje entre ciudades"
        : "Descongestionar acceso";
    const field = project === "travel" ? "seconds" : "delay";
    const factor = project === "travel" ? 0.9 : 0.8;
    return (
      <div key={project}>
        <p className={status(project)}>
          <b>{label}</b>
          {reward(project)}
        </p>
        {!m ? (
          <small>
            {project === "travel"
              ? "Esperando 12 viajes comparables de al menos 8 s de media."
              : "Esperando 12 llegadas desde la misma ciudad con al menos 2 s de demora media."}
          </small>
        ) : (
          <>
            <button className="destination" onClick={() => focus(m.to)}>
              {city(m.from) + " → "}
              {city(m.to)} <MapPin size={14} />
            </button>
            <small>
              Referencia: {average(m.before, field).toFixed(1)} s · objetivo: ≤{" "}
              {(average(m.before, field) * factor).toFixed(1)} s.
            </small>
            <small>
              {m.won ? "Completada" : m.after.n + "/12 nuevos viajes"} · media
              actual{" "}
              {m.after.n ? average(m.after, field).toFixed(1) + " s" : "—"}
            </small>
            {project === "congestion" && (
              <small>
                Sin aumentar la duración total media más de un 10 %.
              </small>
            )}
          </>
        )}
      </div>
    );
  }
  return (
    <section aria-label="Misiones y financiación">
      <h4>
        <Target size={16} /> Misiones y financiación
      </h4>
      <p className={status("hospital")}>
        <b>Conectar hospital</b>
        {reward("hospital")}
      </p>
      {hospital ? (
        <button className="destination" onClick={() => focus(hospital.i)}>
          {hospital.name} · {Math.min(6, hospital.visits)}/6 visitas
          {hospital.connected ? "" : " · Sin acceso"} <MapPin size={14} />
        </button>
      ) : (
        <small>El hospital aparecerá al comenzar el desarrollo regional.</small>
      )}
      {d.won.includes("hospital") && (
        <small className="status-ok">Completada</small>
      )}
      <p className={status("connection")}>
        <b>Conectividad regional</b>
        {reward("connection")}
      </p>
      <small>
        {Math.min(3, served)}/3 instalaciones conectadas con al menos 3 visitas
        completadas cada una.
      </small>
      {d.won.includes("connection") && (
        <small className="status-ok">Completada</small>
      )}
      {traffic("travel", d.travel)}
      {traffic("congestion", d.congestion)}
      <div className="bypass-mission">
        <p className={d.bypass?.won?"status-ok":""}><b>Circunvalaciones</b>{free?"":" · +"+c.bypassReward+" monedas por ciudad"}</p>
        <small>Desvía el tráfico de paso fuera de los núcleos sin empeorar el viaje ni dejar la ciudad aislada.</small>
        {d.bypass ? <>
          <button className="destination" onClick={()=>focus(d.bypass!.city)}>{city(d.bypass.city)} <MapPin size={14}/></button>
          <small>{city(d.bypass.from)} → {city(d.bypass.to)} · {d.bypass.mode===2?"Camiones":"Coches"}</small>
          <small>{d.bypass.won?"Completada":d.bypass.avoided+"/"+c.bypassSamples+" viajes por fuera del núcleo"} · objetivo ≥{Math.round(c.bypassAvoided*100)}% · tiempo máximo {(average(d.bypass.before,"seconds")*c.bypassMaxTimeRatio).toFixed(1)} s</small>
          {!d.bypass.won&&<progress value={d.bypass.after.n} max={c.bypassSamples}/>}
        </>:<small>Esperando {c.bypassSamples} viajes de paso comparables para establecer una referencia real.</small>}
        <small>{d.bypassRewards.length} ciudades descongestionadas por circunvalaciones; premio único por ciudad.</small>
      </div>
      {!free && (
        <p>
          Financiación conseguida:{" "}
          <b>
            {(d.grants + s.ops.safety.bonus).toLocaleString("es-ES")} monedas
          </b>{" "}
          (incluye seguridad vial).
        </p>
      )}
      {free && (
        <small>
          Modo libre: se registran los objetivos sin premios monetarios.
        </small>
      )}
    </section>
  );
}
