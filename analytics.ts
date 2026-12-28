// Anonymous, best-effort Alon Games analytics. No identifiers or persistent queue.
export const analyticsPrivacy = "Estadísticas de uso agregadas: aperturas, acciones de juego y resultados, tipo de dispositivo y familia del navegador. La analítica no guarda IP, User-Agent completo, cookies ni identificadores personales. Respeta las señales DNT/GPC.";
const endpoint = "https://idbuslad-express-alonapi.apps-5.websson.cloud/analytics/v1/events";
const allowed = new Set(["page_view", "game_start", "game_end", "level_complete", "road_built", "city_connected", "accident", "mode_endless", "mode_normal", "challenge_complete", "undo_used"]);
let pageOpened = false;
const bounded = (value: unknown, minimum: number, maximum: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
type Details = { mode?: "normal" | "daily"; outcome?: "win" | "loss" | "abandoned"; level?: number; score?: number; duration_ms?: number };
export function track(event: string, details: Details = {}) {
  try {
    if (typeof window === "undefined" || typeof navigator === "undefined" ||
      window.location.origin !== "https://hexway.alon.one" || !allowed.has(event) ||
      navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true || (window as Window & { doNotTrack?: string }).doNotTrack === "1") return;
    if (event === "page_view") {
      if (pageOpened) return;
      pageOpened = true;
    }
    const payload: {game_slug:string; event:string} & Details = { game_slug: "hexway", event };
    // Whitelist primitive game facts only. Never copy caller objects or text.
    if (event !== "page_view") {
      if (details.mode === "normal" || details.mode === "daily") payload.mode = details.mode;
      if (details.mode === "normal" && bounded(details.level, 1, 1000000)) payload.level = details.level;
      if (event === "game_end" || event === "level_complete") {
        if (details.outcome === "win" || details.outcome === "loss" || details.outcome === "abandoned") payload.outcome = details.outcome;
        if (bounded(details.score, 0, 1000000)) payload.score = details.score;
        if (bounded(details.duration_ms, 0, 86400000)) payload.duration_ms = details.duration_ms;
      }
    }
    void fetch(endpoint, {method: "POST", headers: {"Content-Type": "application/json"},
      credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      keepalive: true, body: JSON.stringify(payload)}).catch(() => {});
  } catch { /* Analytics must never interrupt the game. */ }
}
