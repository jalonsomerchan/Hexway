import test from "node:test";
import assert from "node:assert/strict";
import { stick, Buttons, BUTTON, directionalIndex } from "./gamepad.ts";
test("radial dead zone and diagonals preserve speed", () => {
  assert.deepEqual(stick(.1,.1,.18), [0,0]);
  assert.deepEqual(stick(NaN,1,.18), [0,0]);
  assert.deepEqual(stick(1,0,.18), [1,0]);
  assert.ok(Math.abs(Math.hypot(...stick(1,1,.18))-1)<1e-10);
});
const pressed = (...keys) => Array.from({length:17}, (_,i)=>keys.includes(i));
test("confirmation is a single edge, never repeats or fires on reconnect held", () => {
  const b = new Buttons();
  assert.equal(b.sample(pressed(BUTTON.a),0).edges.size,0);
  b.sample(pressed(),10);
  assert.ok(b.sample(pressed(BUTTON.a),20).edges.has(BUTTON.a));
  assert.equal(b.sample(pressed(BUTTON.a),2000).repeat.size,0);
  b.reset();
  assert.equal(b.sample(pressed(BUTTON.a),2010).edges.size,0);
  b.sample(pressed(),2020);
  assert.ok(b.sample(pressed(BUTTON.a),2030).edges.has(BUTTON.a));
});
test("D-pad repeats only after delay at a bounded interval", () => {
  const b = new Buttons();
  b.sample(pressed(),0);
  assert.ok(b.sample(pressed(BUTTON.right),10).repeat.has(BUTTON.right));
  assert.equal(b.sample(pressed(BUTTON.right),339).repeat.size,0);
  assert.ok(b.sample(pressed(BUTTON.right),340).repeat.has(BUTTON.right));
  assert.equal(b.sample(pressed(BUTTON.right),400).repeat.size,0);
  assert.ok(b.sample(pressed(BUTTON.right),460).repeat.has(BUTTON.right));
});
test("directional navigation favors aligned controls", () => {
  const from = {x: 100,y:100};
  assert.equal(directionalIndex(from,[{x:80,y:100},{x:120,y:150},{x:150,y:102}],"right"),2);
  assert.equal(directionalIndex(from,[{x:80,y:100}],"right"),-1);
});
