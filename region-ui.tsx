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
import { vehicles } from "./config";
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
const icons = [Fuel, Coffee, Warehouse];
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
        <b>{f.visits} visitas</b>
      </div>
      <p>
        {f.kind === 2
          ? "Genera viajes de mercancías y retorno de camiones."
          : "Atrae vehículos que viajan para repostar o descansar."}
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
}: {
  s: ReturnType<typeof initial>;
  capture: () => void;
  focusFacility: (i: number) => void;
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
