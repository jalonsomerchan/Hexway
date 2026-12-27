import { isMotorway } from "./config.ts";
import { useState } from "react";
import { segment } from "./mobility";
import { type Edge, type Net } from "./roads";
import { cityRadius, type World } from "./world";
import {
  auxEligible,
  climbEligible,
  installAux,
  installClimb,
  configureT,
  turboRing,
  serviceParallel,
  bypassRing,
} from "./road-options";

type Props = {
  w: World;
  net: Net;
  i: number;
  e?: Edge;
  preview: (net: Net, total: number) => void;
};
export function RoadOptions({ w, net, i, e, preview }: Props) {
  const [whole, setWhole] = useState(false);
  const [error, setError] = useState("");
  const [extraRadius, setExtraRadius] = useState(2);
  const apply = (r: { next: Net; total: number; error: string }) => {
    setError(r.error);
    if (!r.error && r.next !== net) preview(r.next, r.total);
  };
  const town = w.cities.find((c) => c.i === i);
  const radius = (town ? cityRadius(town) : 6) + extraRadius;
  const arms = net[i] ?? [];
  if (!town && !e) return null;
  return (
    <details className="advanced">
      <summary>Infraestructura especial</summary>
      {town && (
        <>
          <b>Circunvalación automática</b>
          <p>
            Dos carriles por sentido alrededor de la ciudad. Conecta los accesos
            que falten para completar el desvío.
          </p>
          <div className="row">
            {[1, 2, 4].map((n) => (
              <button
                key={n}
                className={extraRadius === n ? "active" : ""}
                onClick={() => setExtraRadius(n)}
              >
                Radio {cityRadius(town) + n}
              </button>
            ))}
          </div>
          <button onClick={() => apply(bypassRing(w, net, i, radius))}>
            Proyectar circunvalación
          </button>
        </>
      )}
      {e && (
        <>
          <div className="row">
            <button
              className={!whole ? "active" : ""}
              onClick={() => setWhole(false)}
            >
              Tramo
            </button>
            <button
              className={whole ? "active" : ""}
              onClick={() => setWhole(true)}
            >
              Tramo completo
            </button>
          </div>
          {isMotorway(e.type) && (
            <>
              <b>Carriles auxiliares</b>
              <p>
                La autovía conserva sus dos carriles principales; el auxiliar se
                destina únicamente al acceso o salida señalada.
              </p>
              <div className="row wrap">
                <button
                  className={e.aux === 1 ? "active" : ""}
                  disabled={!auxEligible(net, i, e, 1)}
                  onClick={() => apply(installAux(net, i, e, 1))}
                >
                  Aceleración
                </button>
                <button
                  className={e.aux === -1 ? "active" : ""}
                  disabled={!auxEligible(net, i, e, -1)}
                  onClick={() => apply(installAux(net, i, e, -1))}
                >
                  Deceleración
                </button>
                {!!e.aux && (
                  <button onClick={() => apply(installAux(net, i, e, 0))}>
                    Retirar auxiliar
                  </button>
                )}
              </div>
              <b>Vía de servicio paralela</b>
              <div className="row">
                <button
                  onClick={() =>
                    apply(serviceParallel(w, net, i, e.to, -1, whole))
                  }
                >
                  Margen izquierdo
                </button>
                <button
                  onClick={() =>
                    apply(serviceParallel(w, net, i, e.to, 1, whole))
                  }
                >
                  Margen derecho
                </button>
              </div>
            </>
          )}
          {(climbEligible(e) || e.climb) && (
            <>
              <b>Carril de vehículos lentos</b>
              <p>
                Separa los camiones y vehículos lentos de los coches en la
                subida. Solo en pendientes.
              </p>
              <button
                className={e.climb ? "active" : ""}
                onClick={() =>
                  apply(
                    installClimb(
                      net,
                      whole ? segment(net, i, e.to) : [[i, e.to]],
                      !e.climb,
                    ),
                  )
                }
              >
                {e.climb
                  ? "Convertir a carriles normales"
                  : "Añadir carril de subida"}
              </button>
            </>
          )}
        </>
      )}
      {arms.length === 3 && !arms.some((a) => a.ring || isMotorway(a.type)) && (
        <>
          <b>Cruce en T</b>
          <p>
            La vía recta recibe prioridad, el brazo lateral cede o se detiene.
          </p>
          <div className="row">
            <button onClick={() => apply(configureT(net, i))}>T · Ceda</button>
            <button onClick={() => apply(configureT(net, i, true))}>
              T · STOP
            </button>
          </div>
        </>
      )}
      {arms.length >= 3 &&
        !arms.some((a) => [6, 8, 9, 24].includes(a.type)) && (
          <>
            <b>Glorieta turbo</b>
            <p>
              Dos carriles de circulación separados: cada vehículo elige el suyo
              al entrar según la salida.
            </p>
            <button
              className={arms[0].turbo ? "active" : ""}
              onClick={() => apply(turboRing(net, i))}
            >
              Instalar turbo
            </button>
          </>
        )}
      {error && (
        <small className="warning" role="alert">
          {error}
        </small>
      )}
    </details>
  );
}
