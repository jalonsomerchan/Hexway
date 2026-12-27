// Standard browser Gamepad mapping (Xbox / Steam Input gamepad template).
export const BUTTON = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7,
  select: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const;
export type Direction = "up" | "down" | "left" | "right";
export type PadSettings = { gamepadSensitivity: number; gamepadDeadzone: number; gamepadInvertX: boolean; gamepadInvertY: boolean };
export const padDefaults: PadSettings = { gamepadSensitivity: 1, gamepadDeadzone: .18, gamepadInvertX: false, gamepadInvertY: false };

export function stick(x: number, y: number, deadzone: number): [number, number] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [0, 0];
  const d = Math.hypot(x, y), z = Math.max(0, Math.min(.9, deadzone));
  if (d <= z) return [0, 0];
  const scale = Math.min(1, (d - z) / (1 - z)) / d;
  return [x * scale, y * scale];
}
export class Buttons {
  private before = new Set<number>();
  private repeatAt = new Map<number, number>();
  private armed = false;
  reset() { this.before.clear(); this.repeatAt.clear(); this.armed = false; }
  sample(pressed: readonly boolean[], now: number) {
    const held = new Set(pressed.flatMap((p, i) => p ? [i] : []));
    const edges = new Set<number>(), repeat = new Set<number>();
    if (!this.armed) {
      this.armed = held.size === 0;
      this.before = held;
      return { edges, repeat };
    }
    for (const i of held) {
      if (!this.before.has(i)) {
        edges.add(i);
        repeat.add(i);
        this.repeatAt.set(i, now + 330);
      } else if (i >= BUTTON.up && i <= BUTTON.right && now >= (this.repeatAt.get(i) ?? Infinity)) {
        repeat.add(i);
        this.repeatAt.set(i, now + 120);
      }
    }
    for (const i of this.before) if (!held.has(i)) this.repeatAt.delete(i);
    this.before = held;
    return { edges, repeat };
  }
}
type Point = { x: number; y: number };
export function directionalIndex(from: Point, candidates: Point[], direction: Direction) {
  const horizontal = direction === "left" || direction === "right";
  const sign = direction === "left" || direction === "up" ? -1 : 1;
  let best = -1, cost = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const dx = candidates[i].x - from.x, dy = candidates[i].y - from.y;
    const along = (horizontal ? dx : dy) * sign, cross = Math.abs(horizontal ? dy : dx);
    if (along <= 4) continue;
    const score = along + cross * 3 + cross * cross / along;
    if (score < cost) { cost = score; best = i; }
  }
  return best;
}
interface Actions {
  settings: () => PadSettings;
  home: () => boolean;
  locked: () => boolean;
  scope: () => HTMLElement | null;
  pan: (dx: number, dy: number) => void;
  zoom: (f: number, x: number, y: number) => void;
  select: (x: number, y: number) => void;
  map: () => HTMLCanvasElement;
  minimap: (el: HTMLElement, x: number, y: number) => void;
  hover: (x: number, y: number) => { x: number; y: number; size: number } | null;
  cancel: () => void;
  roads: () => void;
  inspect: (x: number, y: number) => void;
  cycleTool: (delta: number) => void;
  center: () => void;
  grid: () => void;
  pause: () => void;
  speed: () => void;
  hint: () => string;
  mode: (active: boolean) => void;
}
const selector = 'button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), summary, a[href], [tabindex="0"]';
function controlsIn(root: ParentNode) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(el =>
    el.getClientRects().length > 0 && !el.closest('[inert],[aria-hidden=true]') &&
    getComputedStyle(el).visibility !== "hidden" && !el.hasAttribute("disabled"));
}
const midpoint = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };

export function installGamepad(a: Actions) {
  const cursor = document.createElement("div"), hex = document.createElement("div"), hints = document.createElement("div");
  cursor.className = "pad-cursor"; hex.className = "pad-hex"; hints.className = "pad-hints";
  hex.innerHTML = '<svg viewBox="0 0 100 115.5" preserveAspectRatio="none"><polygon points="50,1 99,29 99,86.5 50,114.5 1,86.5 1,29" fill="none" stroke="#fff3a4" stroke-width="2.5" vector-effect="non-scaling-stroke" /></svg>';
  for (const el of [cursor, hex, hints]) { el.hidden = true; el.setAttribute("aria-hidden", "true"); document.body.append(el); }
  let x = innerWidth / 2, y = innerHeight * .42, active = false, focusMode = false, selectedPad: number | null = null;
  let prevTime = 0, lastScope: HTMLElement | null = null, frame = 0, armedAxes = false, lastHint = "";
  const buttons = new Buttons();
  function clearFocus() {
    if (focusMode && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    focusMode = false;
  }
  function deactivate() {
    clearFocus(); if (active) a.mode(false); active = false; cursor.hidden = hex.hidden = hints.hidden = true;
    document.body.classList.remove("gamepad-active");
  }
  function activate() {
    if (active) return;
    active = true;
    a.mode(true);
    if (a.home()) initialFocus(document.getElementById("root")!);
    document.body.classList.add("gamepad-active");
    hints.hidden = false;
  }
  function focus(el: HTMLElement) {
    focusMode = true;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }
  function initialFocus(root: ParentNode) {
    const list = controlsIn(root);
    const first = list.find(e => e.matches('[data-pad-default]')) ||
      list.find(e => e.matches('.roads .cards .active, .dock .active, .toolbox .active')) || list.find(e => e.matches('.active, .chosen')) || list.find(e => e.matches('.menu')) || list[0];
    if (first) focus(first);
  }
  function navigate(dir: Direction, root: ParentNode) {
    const list = controlsIn(root);
    const current = focusMode ? document.activeElement : null;
    if (!(current instanceof HTMLElement) || !list.includes(current)) { initialFocus(root); return; }
    if (current instanceof HTMLInputElement && ["range","number"].includes(current.type) && (dir === "left" || dir === "right")) {
      try { dir === "left" ? current.stepDown() : current.stepUp(); current.dispatchEvent(new Event("input", { bubbles: true })); current.dispatchEvent(new Event("change", { bubbles: true })); } catch {}
      return;
    }
    if (current instanceof HTMLSelectElement && (dir === "left" || dir === "right")) {
      current.selectedIndex = Math.max(0, Math.min(current.options.length - 1, current.selectedIndex + (dir === "left" ? -1 : 1)));
      current.dispatchEvent(new Event("change", { bubbles: true })); return;
    }
    const candidates = list.filter(el => el !== current);
    const i = directionalIndex(midpoint(current), candidates.map(midpoint), dir);
    if (i >= 0) focus(candidates[i]);
  }
  function choose() {
    const root = a.scope();
    if (root || focusMode) {
      const area = root ?? document.getElementById("root")!;
      const list = controlsIn(area);
      const el = document.activeElement;
      if (el instanceof HTMLElement && list.includes(el)) {
        if (el.matches('input[type=range], input[type=number], select')) return;
        el.click();
      } else initialFocus(area);
      return;
    }
    const el = document.elementFromPoint(x, y);
    const button = el?.closest<HTMLElement>(selector);
    if (button && !button.matches(":disabled")) {
      if (button.matches('input[type=range],input[type=number],select')) focus(button);
      else button.click();
    } else if (el === a.map() && !a.home() && a.hover(x, y)) a.select(x, y);
    else if (el instanceof HTMLElement && el.matches("canvas.mini") && !a.home()) a.minimap(el, x, y);
  }
  const pointer = () => { if (active) deactivate(); };
  const reset = () => { deactivate(); buttons.reset(); armedAxes = false; selectedPad = null; prevTime = 0; lastScope = null; };
  window.addEventListener("pointerdown", pointer, { passive: true });
  window.addEventListener("pointermove", pointer, { passive: true });
  window.addEventListener("keydown", pointer);
  window.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", reset);
  const disconnected = (e: GamepadEvent) => { if (e.gamepad.index === selectedPad) reset(); };
  window.addEventListener("gamepaddisconnected", disconnected);
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(.05, Math.max(0, (now - (prevTime || now)) / 1000));
    prevTime = now;
    if (document.hidden || !document.hasFocus()) return;
    let pads: (Gamepad | null)[];
    try { pads = Array.from(navigator.getGamepads?.() ?? []); } catch { return; }
    const p = pads.find(p => p?.connected && p.mapping === "standard" && p.index === selectedPad)
      ?? pads.find(p => p?.connected && p.mapping === "standard");
    if (!p) { if (selectedPad !== null) reset(); return; }
    if (selectedPad !== p.index) { buttons.reset(); armedAxes = false; selectedPad = p.index; }
    const s = a.settings(), [lx, ly] = stick(p.axes[0], p.axes[1], s.gamepadDeadzone), [rx, ry] = stick(p.axes[2], p.axes[3], s.gamepadDeadzone);
    const trigger = (i: number) => { const v = p.buttons[i]?.value ?? 0; return v > .12 ? (v - .12) / .88 : 0; };
    const zoom = trigger(BUTTON.rt) - trigger(BUTTON.lt);
    const { edges, repeat } = buttons.sample(p.buttons.map(b => b.pressed), now);
    const moving = !!(lx || ly || rx || ry || zoom);
    if (!moving) armedAxes = true;
    if (edges.size || (moving && armedAxes)) activate();
    if (!active) return;
    const root = a.scope();
    if (root !== lastScope) {
      clearFocus();
      if (root) initialFocus(root);
      lastScope = root;
    }
    if (root && (!focusMode || !root.contains(document.activeElement))) initialFocus(root);
    if (armedAxes && !a.home() && !a.locked()) {
      if (lx || ly) { a.pan(-lx * 550 * dt * s.gamepadSensitivity * (s.gamepadInvertX ? -1 : 1), -ly * 550 * dt * s.gamepadSensitivity * (s.gamepadInvertY ? -1 : 1)); }
      if (!root && (rx || ry)) {
        clearFocus();
        x = Math.max(8, Math.min(innerWidth - 8, x + rx * 650 * dt * s.gamepadSensitivity));
        y = Math.max(8, Math.min(innerHeight - 8, y + ry * 650 * dt * s.gamepadSensitivity));
      }
      if (zoom) a.zoom(Math.exp(zoom * dt * 1.8), x, y);
    } else if (root && armedAxes && ry) {
      const target = document.activeElement?.closest<HTMLElement>(".city-dialog,.dialog,.inspector,.toolbox") ?? root;
      target.scrollTop += ry * 500 * dt;
    }
    const directions: Direction[] = ["up", "down", "left", "right"];
    for (const dir of directions) if (repeat.has(BUTTON[dir])) navigate(dir, root ?? document.getElementById("root")!);
    if (edges.has(BUTTON.b)) {
      if (focusMode && !root && !a.home()) clearFocus();
      else a.cancel();
    } else if (edges.has(BUTTON.a)) choose();
    else if (!root && !a.locked() && !a.home()) {
      if (edges.has(BUTTON.x)) { clearFocus(); a.roads(); }
      if (edges.has(BUTTON.y)) { clearFocus(); a.inspect(x, y); }
      if (edges.has(BUTTON.lb)) { clearFocus(); a.cycleTool(-1); }
      if (edges.has(BUTTON.rb)) { clearFocus(); a.cycleTool(1); }
      if (edges.has(BUTTON.l3)) a.center();
      if (edges.has(BUTTON.r3)) a.grid();
      if (edges.has(BUTTON.select)) a.speed();
      if (edges.has(BUTTON.start)) a.pause();
    } else if (edges.has(BUTTON.start) && !root && a.home()) a.pause();
    x = Math.max(8, Math.min(innerWidth - 8, x)); y = Math.max(8, Math.min(innerHeight - 8, y));
    const focusVisible = focusMode || !!a.scope();
    cursor.hidden = focusVisible;
    cursor.style.transform = "translate(" + x + "px," + y + "px)";
    const h = !focusVisible && !a.home() && document.elementFromPoint(x, y) === a.map() ? a.hover(x, y) : null;
    hex.hidden = !h;
    if (h) { hex.style.transform = "translate(" + h.x + "px," + h.y + "px)"; hex.style.width = h.size + "px"; hex.style.height = h.size * 1.155 + "px"; }
    const hint = a.hint();
    if (hint !== lastHint) {
      hints.replaceChildren(...hint.split("    ").map(part => {
        const [key, ...rest] = part.split(" · ");
        const span = document.createElement("span"), kbd = document.createElement("kbd");
        kbd.textContent = key;
        span.append(kbd, document.createTextNode(rest.join(" · ")));
        return span;
      }));
      lastHint = hint;
    }
    hints.hidden = !!document.querySelector("dialog[open]");
  }
  frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); reset(); cursor.remove(); hex.remove(); hints.remove(); window.removeEventListener("pointerdown", pointer); window.removeEventListener("pointermove", pointer); window.removeEventListener("keydown", pointer); window.removeEventListener("blur", reset); document.removeEventListener("visibilitychange", reset); window.removeEventListener("gamepaddisconnected", disconnected); };
}
