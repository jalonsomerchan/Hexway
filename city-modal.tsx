import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Bike,
  CarFront,
  Footprints,
  MapPin,
  Users,
  X,
} from "lucide-react";
import { cfg } from "./config";
import type { initial } from "./sim";
import type { Net } from "./roads";
import type { World } from "./world";
import { facilityNames } from "./region";
import {
  cityConnections,
  citySummary,
  locationName,
  modes,
  total,
  type CityActive,
} from "./city-stats";
import "./city-modal.css";

const format = (n: number) => n.toLocaleString("es-ES");
const period = (t: number) =>
  "semana " +
  (Math.floor(t / cfg.week) + 1) +
  ", día " +
  ((Math.floor(t / (cfg.week / 7)) % 7) + 1) +
  ", " +
  new Date((t * 7 * 86400000) / cfg.week).toISOString().slice(11, 16);
const townTypes = [
  "Residencial",
  "Comercial",
  "Industrial",
  "Educación y salud",
  "Logística",
];
export function CityDirectory({
  w,
  open,
}: {
  w: World;
  open: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const cities = w.cities.filter((c) =>
    (c.name+(c.capital?" Capital":"")).toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es")),
  ).sort((a,b)=>Number(!!b.capital)-Number(!!a.capital));
  return (
    <details className="city-directory">
      <summary>Ciudades ({w.cities.length})</summary>
      {w.cities.length > 20 && (
        <input
          type="search"
          aria-label="Buscar ciudad"
          placeholder="Buscar ciudad…"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      )}
      {cities.slice(0, 40).map((c) => (
        <button
          type="button"
          className="destination"
          key={c.i}
          onClick={() => open(c.i)}
        >
          <MapPin size={16} /> <span>{c.name}{c.capital?" · Capital":""}</span>
          <b>{format(c.pop)}</b>
          <ArrowRight size={14} />
        </button>
      ))}
      {cities.length > 40 && (
        <small>Primeras 40. Utiliza el buscador para ver las demás.</small>
      )}
      {!cities.length && <small>No hay coincidencias.</small>}
    </details>
  );
}
export function CityModal({
  city,
  w,
  net,
  s,
  live,
  close,
  focus,
}: {
  city: number;
  w: World;
  net: Net;
  s: ReturnType<typeof initial>;
  live: CityActive;
  close: () => void;
  focus: (i: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    const previous = document.activeElement;
    el?.showModal();
    return () => {
      if (el?.open) el.close();
      if (
        previous instanceof HTMLElement &&
        previous.isConnected &&
        previous !== document.body
      )
        previous.focus({ preventScroll: true });
    };
  }, []);
  const town = w.cities.find((c) => c.i === city);
  if (!town) return null;
  const facilities = s.region.facilities.filter((f) => f.city === city);
  const a = citySummary(city, facilities, s.cityTraffic, live, s.region.flows);
  const departures = total(a.started),
    arrivals = total(a.arrived),
    connected = facilities.filter((f) => f.connected).length;
  const baseline = s.region.development.basePopulation[city];
  const growth=s.region.development.growthReport[city];
  return (
    <dialog
      ref={dialog}
      className="city-dialog"
      aria-labelledby="city-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          close();
      }}
    >
      <header className="city-dialog-header">
        <div>
          <small>{town.capital?"Capital regional":"Estadísticas de ciudad"} · {townTypes[town.type]}</small>
          <h2 id="city-title">{town.name}</h2>
        </div>
        <button
          type="button"
          aria-label="Cerrar estadísticas de ciudad"
          onClick={close}
        >
          <X size={21} />
        </button>
      </header>
      <div className="city-pills">
        <div>
          <Users size={20} />
          <span>Habitantes</span>
          <strong>{format(town.pop)}</strong>
          {baseline !== undefined && (
            <small>
              {town.pop >= baseline ? "+" : ""}
              {format(town.pop - baseline)} desde el inicio del desarrollo
            </small>
          )}
        </div>
        <div>
          <CarFront size={20} />
          <span>Conductores activos</span>
          <strong>{format(a.drivers)}</strong>
          <small>Vehículos motorizados en ruta</small>
        </div>
        <div>
          <Bike size={20} />
          <span>Bicicletas activas</span>
          <strong>{format(a.cyclists)}</strong>
          <small>Viajes en bicicleta</small>
        </div>
        <div>
          <Footprints size={20} />
          <span>Peatones activos</span>
          <strong>{format(a.walkers)}</strong>
          <small>Viajes a pie</small>
        </div>
      </div>
      <p className="city-note">
        Población real del juego. Conductores, bicicletas y peatones son
        desplazamientos simulados activos dentro de la ciudad o con origen en ella o sus
        instalaciones, en la última medición ({period(live.time)}); no son un
        censo de personas ni vehículos en propiedad y no incluyen emergencias.
      </p>
      <h3>Movilidad registrada</h3>
      <p className="city-note">
        Desde la {period(s.cityTraffic.since)}. Cada intento de viaje con origen
        identificado cuenta, incluidos los trayectos urbanos; no se incluyen los simples cruces de peatones. Los
        viajes de partidas anteriores al registro solo aparecen en el total
        histórico.
      </p>
      <div className="city-summary">
        <div>
          <span>Demanda (intentos)</span>
          <b>{format(a.requested)}</b>
        </div>
        <div>
          <span>Salidas iniciadas</span>
          <b>{format(departures)}</b>
        </div>
        <div>
          <span>Completados desde aquí</span>
          <b>{format(a.completed)}</b>
        </div>
        <div>
          <span>No iniciados</span>
          <b>{format(a.missed)}</b>
        </div>
        <div>
          <span>Cancelados en ruta</span>
          <b>{format(a.interrupted)}</b>
        </div>
        <div>
          <span>Llegadas completadas</span>
          <b>{format(arrivals)}</b>
        </div>
      </div>
      <div className="city-table-scroll">
        <table className="city-table">
          <caption>Desplazamientos por medio de transporte</caption>
          <thead>
            <tr>
              <th scope="col">Medio</th>
              <th scope="col">Activos</th>
              <th scope="col">Salidas</th>
              <th scope="col">Completados</th>
              <th scope="col">No iniciados</th>
            </tr>
          </thead>
          <tbody>
            {modes.map((name, i) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{format(a.active[i])}</td>
                <td>{format(a.started[i])}</td>
                <td>{format(a.finished[i])}</td>
                <td>{format(a.refused[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Red y desarrollo</h3>
      <section className="city-growth" aria-label="Crecimiento semanal">
        <strong>Crecimiento semanal</strong>
        {growth ? <>
          <b className={growth.reason==="growing"?"status-ok":growth.reason==="limit"?"":"status-warn"}>
            {growth.reason==="growing" ? "+"+format(growth.added)+" habitantes" :
              growth.reason==="isolated"?"Estancada · sin conexión interurbana válida":
              growth.reason==="congested"?"Estancada · tráfico saturado":
              growth.reason==="limit"?"Límite de crecimiento alcanzado":"Estancada · pocos viajes completados"}
          </b>
          <small>{growth.completed} viajes interurbanos · {Math.round(growth.reliability*100)}% atendidos · {growth.delay.toFixed(1)} s de demora media.</small>
        </> : <small>Se evalúa al finalizar cada semana. Una red aislada no crece por el tráfico local.</small>}
        <small>Para crecer: conexión legal en ambos sentidos, {cfg.growthMinimumTrips} viajes interurbanos, al menos {Math.round(cfg.growthMinimumReliability*100)}% atendidos y demora media ≤{cfg.growthMaxDelay} s. Hasta +{Math.round(cfg.growth*100)}% por semana y {cfg.growthPopulationLimit.toLocaleString("es-ES")}× la población inicial.</small>
      </section>
      <div className="city-summary">
        <div>
          <span>Accesos directos para turismos</span>
          <b>{cityConnections(net, city)}</b>
        </div>
        <div>
          <span>Instalaciones conectadas</span>
          <b>
            {connected}/{facilities.length}
          </b>
        </div>
        <div>
          <span>Destinos usados (histórico)</span>
          <b>{a.destinations.length}</b>
        </div>
        <div>
          <span>Viajes desde aquí (histórico)</span>
          <b>{format(a.historic)}</b>
        </div>
      </div>
      <p className="city-note">
        Los accesos son salidas habilitadas en el núcleo urbano; no garantizan
        ruta libre durante incidencias. Los destinos son los que han recibido
        viajes completados.
      </p>
      {a.destinations.length > 0 && (
        <>
          <h4>Principales destinos por viajes completados</h4>
          {a.destinations.slice(0, 5).map(([id, n]) => (
            <button
              type="button"
              className="city-link"
              key={id}
              onClick={() => focus(id)}
            >
              <span>{locationName(w, s.region.facilities, id)}</span>
              <b>{format(n)}</b>
              <MapPin size={15} />
            </button>
          ))}
        </>
      )}
      <h4>Barrios, polígonos y servicios asociados</h4>
      {facilities.length ? (
        facilities.map((f) => (
          <button
            type="button"
            className="city-link"
            key={f.i}
            onClick={() => focus(f.i)}
          >
            <span>
              {facilityNames[f.kind]} ·{" "}
              {f.connected ? "Conectado" : "Sin acceso"}
            </span>
            <b>{f.visits} visitas</b>
            <MapPin size={15} />
          </button>
        ))
      ) : (
        <p className="city-note">
          Aún no hay instalaciones asociadas a esta ciudad.
        </p>
      )}
      <button
        type="button"
        className="active city-focus"
        onClick={() => focus(city)}
      >
        <MapPin size={17} /> Centrar mapa en {town.name}
      </button>
    </dialog>
  );
}
