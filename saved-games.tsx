import { useEffect, useRef, useState } from "react";
import { ChevronRight, Save as Disk, Trash2 } from "lucide-react";
import { games, deleteGame, formatSaveDate, type Save } from "./save";
import { mapPresets } from "./world";

function title(game: Save) {
  const town = game.cities.find(c=>c.capital) ?? game.cities[0];
  return town?.name ? town.name + (town.capital ? " · Capital" : "") : "Región #" + game.seed;
}

export function SavedGames({resume}: {resume:(game:Save)=>void}) {
  const [saved,setSaved]=useState<Save[]>([]), [status,setStatus]=useState<"loading"|"ready"|"error">("loading"),
    [confirm,setConfirm]=useState<number|null>(null), [deleting,setDeleting]=useState(false), [error,setError]=useState("");
  const first=useRef<HTMLButtonElement>(null), cancel=useRef<HTMLButtonElement>(null);
  const retry=()=>{
    setStatus("loading");setError("");
    games().then(rows=>{setSaved(rows);setStatus("ready");}).catch(()=>setStatus("error"));
  };
  useEffect(()=>{retry();},[]);
  useEffect(()=>{if(confirm!==null)cancel.current?.focus();},[confirm]);
  useEffect(()=>{if(status==="ready" && confirm===null) first.current?.focus({preventScroll:true});},[status,confirm]);
  const remove=async(id:number)=>{
    setDeleting(true);setError("");
    try {
      await deleteGame(id);
      setSaved(rows=>rows.filter(game=>game.id!==id));
      setConfirm(null);
    } catch {setError("No se pudo borrar la partida. Inténtalo de nuevo.");}
    finally{setDeleting(false);}
  };
  return <div className="saved-games" aria-label="Partidas guardadas">
    {status==="loading" && <p role="status">Cargando partidas…</p>}
    {status==="error" && <div role="alert"><p>No se pudieron leer las partidas guardadas.</p><button onClick={retry}>Reintentar</button></div>}
    {status==="ready" && !saved.length && <div className="saved-empty"><Disk size={30}/><p>No hay partidas guardadas en este dispositivo.</p><small>Las partidas nuevas se guardarán aquí automáticamente.</small></div>}
    {status==="ready" && saved.length>0 && <p className="saved-count">{saved.length} partida{saved.length===1?"":"s"} · más recientes primero</p>}
    {saved.map((game,k)=>{
      const isConfirm=confirm===game.id;
      const map=mapPresets.find(p=>p.n===game.n)?.label ?? game.n+"×"+game.n;
      const played=formatSaveDate(game.lastPlayedAt);
      return <article className="saved-slot" key={game.id} data-save-id={game.id}>
        <div className="saved-slot-content">
          <div className="saved-icon"><Disk size={23}/></div>
          <div className="saved-slot-info">
            <strong>{title(game)}</strong>
            <small>{game.free?"Modo libre":"Desafío"} · {map} · {game.cities.length} ciudades</small>
            <small>Semana {game.state.week} · Mapa #{game.seed}</small>
            {played ? <small>Última partida: <time dateTime={new Date(game.lastPlayedAt!).toISOString()}>{played}</time></small> :
              <small>Última partida: no registrada{formatSaveDate(game.createdAt??game.id) ? " · Creada: "+formatSaveDate(game.createdAt??game.id) : ""}</small>}
          </div>
        </div>
        {isConfirm ? <div className="saved-confirm" role="group" aria-label="Confirmar eliminación">
          <p>¿Borrar esta partida? Se eliminará su progreso definitivamente.</p>
          <div className="saved-actions">
            <button ref={cancel} disabled={deleting} onClick={()=>{setConfirm(null);setError("");}}>Cancelar</button>
            <button className="danger" disabled={deleting} onClick={()=>remove(game.id)}>{deleting?"Borrando…":"Borrar partida"}</button>
          </div>
        </div> : <div className="saved-actions">
          <button ref={k===0?first:undefined} data-pad-default={k===0?"":undefined} className="menu active saved-resume" disabled={confirm!==null} onClick={()=>resume(game)} aria-label={"Continuar "+title(game)+" semana "+game.state.week}>Continuar <ChevronRight size={17}/></button>
          <button className="saved-delete" title="Borrar partida" aria-label={"Borrar "+title(game)+" semana "+game.state.week} disabled={confirm!==null} onClick={()=>{setConfirm(game.id);setError("");}}><Trash2 size={18}/></button>
        </div>}
      </article>;
    })}
    {error&&<p role="alert" className="danger">{error}</p>}
  </div>;
}
