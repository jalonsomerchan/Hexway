import { migrate } from "./migration.ts";
import type { World } from "./world.ts";
import type { Net } from "./roads.ts";
import type { initial } from "./sim.ts";
export type Save = {
  version: 1 | 2;
  id: number;
  free: boolean;
  seed: number;
  n: number;
  cities: World["cities"];
  net: Net;
  state: ReturnType<typeof initial>;
  demand: number;
};
let db = new Promise<IDBDatabase>((ok, fail) => {
  let r = indexedDB.open("HexWay", 1);
  r.onupgradeneeded = () =>
    r.result.createObjectStore("games", { keyPath: "id" });
  r.onsuccess = () => ok(r.result);
  r.onerror = fail;
});
export async function games() {
  let d = await db;
  return new Promise<Save[]>((ok, fail) => {
    let r = d.transaction("games").objectStore("games").getAll();
    r.onsuccess = () => ok(r.result.reverse().map(migrate));
    r.onerror = fail;
  });
}
export async function save(s: Save) {
  let d = await db;
  return new Promise<void>((ok, fail) => {
    let t = d.transaction("games", "readwrite");
    t.objectStore("games").put(s);
    t.oncomplete = () => ok();
    t.onabort = fail;
  });
}
