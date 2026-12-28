import { test } from "node:test";
import assert from "node:assert/strict";
import {
  intersectsSegment,
  placeBuildConfirmation,
} from "./build-confirmation.ts";

const overlap = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const cases = [
  {
    screen: { x: 0, y: 0, w: 1280, h: 800 },
    width: 250,
    height: 114,
    anchor: [640, 220],
    segments: [
      [
        [640, 120],
        [640, 700],
      ],
    ],
    protectedPoints: [
      [640, 120],
      [640, 700],
    ],
    clearance: 17,
    obstacles: [
      { x: 350, y: 330, w: 580, h: 380 },
      { x: 420, y: 12, w: 440, h: 48 },
    ],
  },
  {
    screen: { x: 0, y: 0, w: 390, h: 844 },
    width: 250,
    height: 114,
    anchor: [70, 250],
    segments: [
      [
        [70, 105],
        [70, 340],
      ],
    ],
    protectedPoints: [
      [70, 105],
      [70, 340],
    ],
    clearance: 17,
    obstacles: [
      { x: 4, y: 430, w: 382, h: 360 },
      { x: 4, y: 12, w: 382, h: 48 },
    ],
  },
  {
    screen: { x: 0, y: 0, w: 1280, h: 800 },
    width: 250,
    height: 110,
    anchor: [100, 240],
    segments: [
      [
        [90, 110],
        [475, 330],
      ],
      [
        [475, 330],
        [720, 190],
      ],
      [
        [720, 190],
        [1160, 430],
      ],
    ],
    protectedPoints: [
      [90, 110],
      [1160, 430],
    ],
    clearance: 14,
    obstacles: [{ x: 350, y: 390, w: 580, h: 320 }],
  },
  {
    screen: { x: 0, y: 0, w: 844, h: 390 },
    width: 250,
    height: 100,
    anchor: [-1000, -1000],
    segments: [
      [
        [100, 109],
        [200, 145],
      ],
    ],
    protectedPoints: [[-1000, -1000]],
    clearance: 14,
    obstacles: [
      { x: 175, y: 205, w: 494, h: 174 },
      { x: 230, y: 14, w: 400, h: 48 },
    ],
  },
  {
    screen: { x: 0, y: 0, w: 390, h: 844 },
    width: 250,
    height: 122,
    anchor: [195, 200],
    segments: [],
    protectedPoints: [[195, 200]],
    clearance: 55,
    obstacles: [{ x: 4, y: 400, w: 382, h: 380 }],
  },
];
test("clipping handles diagonals, horizontal/vertical edges and points", () => {
  const r = { x: 100, y: 100, w: 100, h: 100 };
  assert.ok(
    intersectsSegment(r, [
      [50, 50],
      [250, 250],
    ]),
  );
  assert.ok(
    intersectsSegment(r, [
      [150, 0],
      [150, 500],
    ]),
  );
  assert.ok(
    intersectsSegment(r, [
      [100, 100],
      [100, 100],
    ]),
  );
  assert.ok(
    !intersectsSegment(r, [
      [20, 110],
      [90, 200],
    ]),
  );
  assert.ok(
    !intersectsSegment(r, [
      [10, 10],
      [99, 99],
    ]),
  );
});
for (const [i, c] of cases.entries())
  test("no road, endpoints, or panels obscured — layout " + i, () => {
    const p = placeBuildConfirmation(c);
    assert.ok(
      p.x >= 0 &&
        p.y >= 0 &&
        p.x + p.w <= c.screen.w &&
        p.y + p.h <= c.screen.h,
    );
    for (const a of c.obstacles)
      assert.ok(!overlap(p, a), JSON.stringify({ p, a }));
    const r = {
      x: p.x - c.clearance,
      y: p.y - c.clearance,
      w: p.w + 2 * c.clearance,
      h: p.h + 2 * c.clearance,
    };
    for (const s of c.segments)
      assert.ok(!intersectsSegment(r, s), JSON.stringify({ p, s }));
    for (const a of c.protectedPoints)
      assert.ok(!intersectsSegment(r, [a, a]), JSON.stringify({ p, a }));
  });
