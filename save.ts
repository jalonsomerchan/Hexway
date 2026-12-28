import { migrate } from "./migration.ts";
import type { World } from "./world.ts";
import type { Net } from "./roads.ts";
import type { initial } from "./sim.ts";
export type Save = {
  version: 1 | 2;
  id: number;
  createdAt?: number; // Old slots have a timestamp id but no exact last-played date.
  lastPlayedAt?: number;
  free: boolean;
  seed: number;
  n: number;
  cities: World["cities"];
  net: Net;
  state: ReturnType<typeof initial>;
  demand: number;
};
let lastId=0;
export function newSaveId(now = Date.now()) {
  lastId = Math.max(lastId+1, now);
  return lastId;
}
export function formatSaveDate(value?: number) {
  if (!Number.isFinite(value) || !value || value<0 || !Number.isFinite(new Date(value).getTime())) return "";
  return new Intl.DateTimeFormat("es-ES",{dateStyle:"medium",timeStyle:"short"}).format(value);
}
export function sortSaves(rows: Save[]) {
  return [...rows].sort((a,b)=>(b.lastPlayedAt??b.createdAt??b.id)-(a.lastPlayedAt??a.createdAt??a.id) || b.id-a.id);
}
let db: Promise<IDBDatabase> | undefined;
function database() {
  if (!db) db = new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open("HexWay", 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains("games"))
        r.result.createObjectStore("games", { keyPath: "id" });
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => {r.result.close(); db=undefined;};
      ok(r.result);
    };
    r.onblocked = () => fail(new Error("Base de datos ocupada"));
    r.onerror = () => fail(r.error);
  }).catch(error=>{db=undefined;throw error;});
  return db;
}
export async function games() {
  let d = await database();
  return new Promise<Save[]>((ok, fail) => {
    let r = d.transaction("games").objectStore("games").getAll();
    r.onsuccess = () => ok(sortSaves(r.result.map(migrate)));
    r.onerror = fail;
  });
}
export async function save(s: Save) {
  let d = await database();
  return new Promise<void>((ok, fail) => {
    let t = d.transaction("games", "readwrite");
    t.objectStore("games").put(s);
    t.oncomplete = () => ok();
    t.onerror = fail;
    t.onabort = fail;
  });
}

export async function deleteGame(id: number) {
  const d=await database();
  return new Promise<void>((ok,fail)=>{
    const t=d.transaction("games","readwrite");
    t.objectStore("games").delete(id);
    t.oncomplete=()=>ok();
    t.onerror=fail;
    t.onabort=fail;
  });
}
