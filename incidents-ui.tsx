import { useMemo } from "react";
import { Ambulance, CircleAlert, Route, TrafficCone, ShieldCheck, TrendingDown } from "lucide-react";
import { cfg as c,names } from "./config";
import { activeTeams, canPartiallyOpen, hireCost, towStatus, type Event, type Ops, type Command } from "./operations";
import type { Net } from "./roads";
import type { World } from "./world";
import { pair } from "./mobility";
import { roadHotspots } from "./incident-prevention";
import "./incidents-ui.css";

type Common={o:Ops;time:number;cash:number;free:boolean;send:(cmd:Command)=>void};
export function AssistanceTeams({o,time,cash,free,send}:Common){
  const busy=activeTeams(o),hiring=hireCost(time),teams=o.assistanceTeams??0;
  return <div className="assistance-teams">
    <div className="incident-title"><Ambulance size={18}/><strong>Asistencia contratada</strong></div>
    <div className="row">
      <button aria-label="Reducir equipos de asistencia" disabled={teams<=busy} onClick={()=>send({action:"assistanceTeams",value:teams-1})}>−</button>
      <b>{teams} · {Math.max(0,teams-busy)} libres</b>
      <button aria-label="Contratar equipo de asistencia" disabled={teams>=c.assistanceMax||(!free&&cash<hiring)} onClick={()=>send({action:"assistanceTeams",value:teams+1})}>+</button>
    </div>
    <small>{free?"Modo libre":teams*c.assistanceWeekly+" monedas/semana"} · {free?"Contrata sin coste":hiring+" monedas por nuevo equipo esta semana"}. Cada equipo atiende una incidencia. Grúa externa: {c.externalTow} monedas por aviso.</small>
  </div>;
}

export function IncidentPanel({ev,net,o,time,cash,free,send}:Common&{ev:Event;net:Net}){
  const remaining=Math.max(0,Math.ceil(ev.end-time)),available=activeTeams(o)<o.assistanceTeams;
  const status=towStatus(o,ev),manual=!!o.manualClosures[pair(ev.i,ev.j)],partial=canPartiallyOpen(net,ev);
  const a=net[ev.i]?.find(e=>e.to===ev.j),b=net[ev.j]?.find(e=>e.to===ev.i);
  const open=(a&&b)?Math.max(0,a.lanes-ev.closed)+Math.max(0,b.lanes-ev.closed):0;
  const flow=ev.flowIds?.length??0,reward=c.responseReward[ev.kind]??0;
  const queue=(o.stats[ev.i+"-"+ev.j]?.queue??0)+(o.stats[ev.j+"-"+ev.i]?.queue??0);
  const act=(action:string,value=0)=>send({action,value,incidentId:ev.id,i:ev.i,j:ev.j});
  return <div className="incident-card" aria-label="Gestionar accidente">
    <div className="incident-title"><CircleAlert size={20}/><strong>{ev.kind===0?"Accidente leve":"Accidente grave"}</strong><b>{remaining}s</b></div>
    <progress aria-label="Tiempo estimado restante" max={ev.kind===0?c.minor:c.major} value={remaining}/>
    <small>{ev.cause??"Incidencia vial"} · {free?"Modo libre":"Pérdida: "+(ev.loss??0)+" monedas"} · {queue} en cola</small>
    <div className="incident-road-state"><TrafficCone size={16}/> {manual?"Corte manual activo":open>0?open+" carriles disponibles":"Vía cerrada"}</div>
    <b>¿Qué quieres hacer?</b>
    <button className="incident-primary" disabled={status!=="waiting"||(!available&&!free&&cash<c.externalTow)||!ev.interactive&&!ev.tow} onClick={()=>act("incidentTow")}>
      <Ambulance size={18}/>{status==="arrived"?"Grúa en el lugar":status==="sent"?"Grúa enviada":!ev.interactive?"Asistencia anterior en curso":available?"Enviar grúa del equipo":"Enviar grúa externa"}{status==="waiting"&&ev.interactive&&<small>{free||available?"Sin coste adicional":c.externalTow+" monedas"}</small>}
    </button>
    {ev.towDue!==undefined&&status==="sent"&&<small>Equipo local en camino · {Math.max(0,Math.ceil(ev.towDue-time))} s.</small>}
    {status==="sent"&&ev.towDue===undefined&&<small>El vehículo se dirige a la incidencia por la red de carreteras.</small>}
    {!!ev.arrived.length&&<small>En el lugar: {ev.arrived.map(v=>["Policía","Ambulancia","Grúa"][v-6]).join(" · ")}</small>}
    <div className="row wrap">
      <button className={ev.closed===99?"active":""} aria-pressed={ev.closed===99} disabled={ev.closed===99} onClick={()=>act("incidentLanes",99)}><TrafficCone size={15}/> Cortar toda la vía</button>
      <button className={ev.closed===1?"active":""} aria-pressed={ev.closed===1} disabled={!partial||ev.closed===1} onClick={()=>act("incidentLanes",1)}>Mantener un carril libre</button>
    </div>
    {!partial&&ev.closed===99&&<small>Para abrir un carril hace falta una vía con varios carriles y, en un accidente grave, autorización tras llegar la asistencia.</small>}
    {manual&&<small>Este tramo tiene además un cierre manual; la gestión del accidente no lo elimina.</small>}
    <button className={ev.detour?"active":""} aria-pressed={!!ev.detour} onClick={()=>act("incidentDetour",ev.detour?0:1)}><Route size={16}/>{ev.detour?"Desvío preferente activo":"Priorizar itinerarios alternativos"}</button>
    <small>Los coches usan el desvío si existe; si no, mantienen el acceso disponible o esperan.</small>
    <div className="incident-reward">
      <div className="row"><ShieldCheck size={17}/><b>Circulación mantenida</b><strong>{Math.min(flow,c.responseTrafficTarget)}/{c.responseTrafficTarget}</strong></div>
      <progress aria-label="Vehículos que han circulado durante la incidencia" max={c.responseTrafficTarget} value={Math.min(flow,c.responseTrafficTarget)}/>
      <small>{free?"Objetivo de flujo":reward+" monedas al resolver"} · {flow} vehículos han pasado o usado un desvío real; requiere tu intervención.</small>
    </div>
    <AssistanceTeams o={o} time={time} cash={cash} free={free} send={send}/>
    {free&&<button onClick={()=>send({action:"clear",value:0,i:ev.i,j:ev.j})}>Retirar incidencia</button>}
  </div>;
}

export function IncidentCenter({o,time,cash,free,send,w,net,focus,riskMap,queueMap}:Common&{
  w:World;net:Net;focus:(i:number,j:number)=>void;riskMap:()=>void;queueMap:()=>void;
}){
  const hotspots=useMemo(()=>roadHotspots(w,net,o),[w,net,o.stats,o.weather]);
  const active=o.incidents.filter(e=>e.kind!==2);
  return <div className="incident-card incident-center">
    <div className="incident-title"><ShieldCheck size={19}/><strong>Gestión de tráfico</strong></div>
    <div className="quick-metrics">
      <span><small>Incidencias activas</small><b>{active.length}</b></span>
      <span><small>Flujo mantenido</small><b>{o.incidentTraffic??0}</b></span>
      <span><small>Bonif. asistencia</small><b>{o.responseBonuses??0}</b></span>
    </div>
    {active.map(ev=><button key={ev.id} onClick={()=>focus(ev.i,ev.j)} className="incident-link"><CircleAlert size={15}/>{ev.kind===0?"Accidente leve":"Accidente grave"} · gestionar · {Math.max(0,Math.ceil(ev.end-time))} s</button>)}
    <AssistanceTeams o={o} time={time} cash={cash} free={free} send={send}/>
    <div className="incident-title"><TrendingDown size={18}/><b>Cuellos de botella</b><button onClick={queueMap}>Mapa de colas</button></div>
    <small>Reduce un 15% la espera media y un 10% el tiempo medio para ganar los objetivos opcionales de eficiencia.</small>
    {hotspots.congested.map(a=><button key={a.i+"-"+a.j} onClick={()=>focus(a.i,a.j)}>{names[net[a.i]?.find(e=>e.to===a.j)?.type??0]} · {a.queue} en cola · {Math.round(a.ratio*100)}% capacidad</button>)}
    {!hotspots.congested.length&&<small>Sin cuellos de botella destacados aún.</small>}
    <div className="incident-title"><ShieldCheck size={18}/><b>Prevención</b><button onClick={riskMap}>Mapa de riesgo</button></div>
    <small>Estimación del riesgo del juego antes de que haya accidentes, según velocidad, cruces, tráfico, firme y clima.</small>
    {hotspots.risky.map(a=><button key={a.i+"-"+a.j} onClick={()=>focus(a.i,a.j)}>{names[net[a.i]?.find(e=>e.to===a.j)?.type??0]} · riesgo {a.risk.toFixed(1)} · mejorar vía</button>)}
    {!hotspots.risky.length&&<small>Sin puntos críticos con tráfico medido. El mapa muestra también las vías nuevas.</small>}
  </div>;
}
