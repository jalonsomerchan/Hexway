import { ruralSurface } from "./road-classes.ts";
import { pivot, bend, section, shift, mix, type Pose } from "./geometry.ts";
import { layer } from "./world.ts";
import type { Net, Edge } from "./roads.ts";
type C = CanvasRenderingContext2D;
export function pavement(c: C, net: Net, keys: number[]) {
  c.save();
  c.scale(32, 32);
  c.lineJoin = "round";
  c.lineCap = "butt";
  for (const z of [1, 0, 2]) {
    const pieces: (() => void)[][] = [[], [], [], []];
    for (const i of keys) {
      if (Math.floor(i / layer) !== z) continue;
      const edges = net[i];
      const through = edges.length === 2 && !edges[0].ring;
      for (const [index, e] of edges.entries()) {
        if (through && index) break;
        const j = e.to,
          prev = through ? edges[1].to : -1,
          [x, y] = pivot(net, i),
          [u, v] = pivot(net, j);
        const b = section(net, i, j),
          a = through ? section(net, prev, i) : b;
        const incoming = through ? net[prev].find((f) => f.to === i)! : e;
        const arc = through ? bend(prev, i, j, net) : null;
        const steps = arc?.angle ? 24 : 6;
        const at = (t: number): Pose =>
          arc
            ? arc.at(t)
            : {
                x: x + (u - x) * t * 0.5,
                y: y + (v - y) * t * 0.5,
                angle: Math.atan2(v - y, u - x),
              };
        const samples = Array.from({ length: steps + 1 }, (_, k) =>
          at(k / steps),
        );
        function strip(
          l0: number,
          l1: number,
          r0: number,
          r1: number,
          color: string,
          extSize = 0.02,
          from = 0,
          to = steps,
        ) {
          c.beginPath();
          for (let dir of [1, -1])
            for (let n = 0; n <= to - from; n++) {
              const k = dir > 0 ? from + n : to - n,
                t = k / steps,
                p = samples[k];
              const limit =
                arc?.angle === 2 ? Math.abs(arc.radius) * 0.96 : Infinity;
              const d = dir > 0 ? mix(l0, l1, t) : mix(r0, r1, t);
              const q = shift(
                p,
                Math.sign(d) === Math.sign(arc?.radius ?? 0)
                  ? Math.max(-limit, Math.min(limit, d))
                  : d,
              );
              const ext = k === from ? -extSize : k === to ? extSize : 0;
              c.lineTo(
                q.x + ext * Math.cos(p.angle),
                q.y + ext * Math.sin(p.angle),
              );
            }
          c.closePath();
          c.fillStyle = color;
          c.fill();
        }
        const colorsFor = (f: Edge) => {
          const bridge = f.type === 11 || f.type === 13 || z === 2;
          const asphalt =
            f.type === 12
              ? "#283344"
              : f.type === 9
                ? "#299779"
                : f.type === 8
                  ? "#dca574"
                  : (ruralSurface(f.type) ?? "#505e70");
          return [
            bridge
              ? "#384f60"
              : f.type === 25
                ? "#8f6556"
                : f.type === 2
                  ? "#526372"
                  : "#738272",
            bridge
              ? "#fff5d5"
              : f.type === 25
                ? "#f4d0a6"
                : f.type === 2
                  ? "#ece9de"
                  : "#e9e7d8",
            asphalt,
          ];
        };
        const beforeColors = colorsFor(incoming),
          afterColors = colorsFor(e);
        for (const [k, extra] of [
          [0, 0.053],
          [1, 0.033],
          [2, 0],
        ] as const)
          pieces[k].push(() => {
            const draw = (color: string, from = 0, to = steps) =>
              strip(
                -a.half - extra,
                -b.half - extra,
                a.half + extra,
                b.half + extra,
                color,
                extra ? 0.002 : 0.035,
                from,
                to,
              );
            if (through && beforeColors[k] !== afterColors[k]) {
              draw(beforeColors[k], 0, steps / 2);
              draw(afterColors[k], steps / 2, steps);
            } else draw(afterColors[k]);
            if (!through) {
              c.beginPath();
              c.arc(x, y, b.half + extra, 0, 2 * Math.PI);
              c.fill();
            }
          });
        pieces[3].push(() => {
          const mark = (
            left: number,
            right: number,
            width: number,
            color: string,
            dash = false,
          ) => {
            c.beginPath();
            for (let k = 0; k <= steps; k++) {
              const p = shift(samples[k], mix(left, right, k / steps));
              // Carry the paint over the asphalt cap where elevation changes.
              const cap = k === 0 && through ? -0.045 : k === steps ? 0.045 : 0;
              c.lineTo(
                p.x + cap * Math.cos(p.angle),
                p.y + cap * Math.sin(p.angle),
              );
            }
            c.setLineDash(dash ? [0.13, 0.11] : []);
            c.lineWidth = width;
            c.strokeStyle = color;
            c.stroke();
            c.setLineDash([]);
          };
          if (
            e.type !== 8 &&
            e.type !== 9 &&
            e.type !== 20 &&
            e.type !== 25 &&
            (!through || incoming.type !== 25)
          ) {
            if (e.sidewalk || e.barrier || e.guardrail)
              mark(
                a.half + 0.018,
                b.half + 0.018,
                0.035,
                e.barrier ? "#455260" : e.guardrail ? "#8093a2" : "#fff6d8",
              );
            if (
              through &&
              (edges[1].sidewalk || edges[1].barrier || edges[1].guardrail)
            )
              mark(
                -a.half - 0.018,
                -b.half - 0.018,
                0.035,
                edges[1].barrier
                  ? "#455260"
                  : edges[1].guardrail
                    ? "#8093a2"
                    : "#fff6d8",
              );
            if (a.core || b.core) {
              strip(
                a.divider - a.core / 2,
                b.divider - b.core / 2,
                a.divider + a.core / 2,
                b.divider + b.core / 2,
                e.rev ? "#505e70" : "#99b979",
                0.045,
              );
              for (const d of [-1, 1])
                mark(
                  a.divider + (d * a.core) / 2,
                  b.divider + (d * b.core) / 2,
                  0.016,
                  "#ffe197",
                  e.rev,
                );
            } else if (a.right * a.left || b.right * b.left)
              mark(
                a.divider,
                b.divider,
                0.022,
                "#fff6d1",
                e.passing && incoming.passing,
              );
            for (const d of [-1, 1]) {
              const na = d > 0 ? a.right : a.left,
                nb = d > 0 ? b.right : b.left;
              for (let k = 1; k < Math.max(na, nb); k++)
                mark(
                  a.divider + d * (Math.min(na, k) * a.w + a.core / 2),
                  b.divider + d * (Math.min(nb, k) * b.w + b.core / 2),
                  0.016,
                  "#fff",
                  e.passing,
                );
              mark(d * (a.half - 0.02), d * (b.half - 0.02), 0.014, "#e1e4df");
            }
          }
          if (e.type === 25 || (through && incoming.type === 25)) {
            // Paver joints read as brick rather than a painted asphalt lane.
            for (let k = 1; k < steps; k += arc?.angle ? 4 : 2) {
              if (through && (k < steps / 2 ? incoming.type : e.type) !== 25)
                continue;
              const p = samples[k],
                half = mix(a.half, b.half, k / steps);
              const left = shift(p, -half),
                right = shift(p, half);
              c.beginPath();
              c.moveTo(left.x, left.y);
              c.lineTo(right.x, right.y);
              c.strokeStyle = "#8f594b";
              c.lineWidth = 0.018;
              c.stroke();
            }
          }
          const signs = (f: Edge, t: number, reverse: boolean) => {
            const p = at(t);
            if (f.aux) {
              const d = shift(
                p,
                (reverse ? -1 : 1) * (reverse ? a : b).offset(2),
              );
              c.save();
              c.translate(d.x, d.y);
              c.rotate(p.angle + (reverse ? Math.PI : 0));
              c.fillStyle = "#fff";
              c.beginPath();
              c.moveTo(0.06, 0);
              c.lineTo(-0.04, -0.026);
              c.lineTo(-0.04, 0.026);
              c.fill();
              c.restore();
            }
            c.save();
            c.translate(p.x, p.y);
            c.rotate(p.angle + (reverse ? Math.PI : 0));
            c.scale(1 / 32, 1 / 32);
            const w = 32 * (reverse ? a.half : b.half);
            if (f.bump || f.raised || f.overpass) {
              c.fillStyle = f.overpass ? "#c8d6dd" : "#f3a544";
              c.fillRect(-1, -w, 3, w * 2);
            }
            if ((f.cross || f.raised) && !f.overpass) {
              c.fillStyle = "#fff";
              for (let m = -w; m < w; m += 2) c.fillRect(-2, m, 4, 1);
            }
            if (f.rule || f.approach > 0 || f.radar || f.school) {
              c.fillStyle = ["#243346", "#e94734", "#ffbd32", "#293345"][
                f.approach > 0 ? f.approach : f.rule
              ];
              c.beginPath();
              c.arc(0, w + 2, 2.4, 0, 7);
              c.fill();
              c.fillStyle = "#fff";
              c.fillRect(-1, w + 1, 2, 1);
            }
            if (f.ring || (f.type === 15 && f.lanes)) {
              c.fillStyle = f.ring ? "#ff8b67" : "#fff";
              c.beginPath();
              c.moveTo(-2, -1.7);
              c.lineTo(2, 0);
              c.lineTo(-2, 1.7);
              c.fill();
            }
            c.restore();
          };
          signs(e, through ? 0.84 : 0.68, false);
          if (through) signs(edges[1], 0.16, true);
        });
      }
    }
    for (const pass of pieces) for (const draw of pass) draw();
  }
  c.restore();
}
