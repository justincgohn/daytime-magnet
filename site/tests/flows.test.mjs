import { test } from "node:test";
import assert from "node:assert/strict";
import { arcPath, widthScale, flowList } from "../js/flows.js";

// "M x1,y1 Q cx,cy x2,y2" into numbers.
function parse(d) {
  const m = /^M(-?[\d.]+),(-?[\d.]+)Q(-?[\d.]+),(-?[\d.]+) (-?[\d.]+),(-?[\d.]+)$/.exec(d);
  assert.ok(m, `unexpected path ${d}`);
  const n = m.slice(1).map(Number);
  return { start: [n[0], n[1]], ctrl: [n[2], n[3]], end: [n[4], n[5]] };
}

test("arcPath starts and ends at the given points", () => {
  const p = parse(arcPath([10, 20], [110, 20]));
  assert.deepEqual(p.start, [10, 20]);
  assert.deepEqual(p.end, [110, 20]);
  const q = parse(arcPath([300.5, 40.25], [12, 400]));
  assert.deepEqual(q.start, [300.5, 40.25]);
  assert.deepEqual(q.end, [12, 400]);
});

test("arcPath bows to one side by 20% of the length", () => {
  const p = parse(arcPath([0, 0], [100, 0]));
  // Midpoint is (50, 0); the control point sits 20 off the line.
  assert.equal(p.ctrl[0], 50);
  assert.equal(Math.abs(p.ctrl[1]), 20);
  // Reversing the direction bows to the other side of the line.
  const r = parse(arcPath([100, 0], [0, 0]));
  assert.equal(r.ctrl[1], -p.ctrl[1]);
  const s = parse(arcPath([0, 0], [30, 40]));
  const dist = Math.hypot(s.ctrl[0] - 15, s.ctrl[1] - 20);
  assert.ok(Math.abs(dist - 10) < 0.01, `bow ${dist}`);
});

test("arcPath of a zero-length line is a point, not NaN", () => {
  const d = arcPath([5, 5], [5, 5]);
  assert.doesNotMatch(d, /NaN/);
  assert.deepEqual(parse(d).end, [5, 5]);
});

test("widthScale runs 1 to 6 px on a square root", () => {
  const w = widthScale(10000);
  assert.equal(w(10000), 6);
  assert.equal(w(0), 1);
  assert.equal(w(2500), 3.5);
  assert.ok(w(100) < w(1000));
  assert.equal(w(20000), 6);
  assert.equal(w(-5), 1);
});

test("widthScale with no workers gives 1 px, never NaN", () => {
  for (const max of [0, null, undefined, NaN]) {
    const w = widthScale(max);
    assert.equal(w(0), 1);
    assert.equal(w(50), 1);
  }
});

test("flowList picks one direction and year, or null", () => {
  const doc = { in: { 2024: [["48491", 100]] }, out: { 2024: [["48491", 50]] } };
  assert.deepEqual(flowList(doc, "in", 2024), [["48491", 100]]);
  assert.deepEqual(flowList(doc, "out", "2024"), [["48491", 50]]);
  assert.equal(flowList(doc, "in", 2023), null);
  assert.equal(flowList(null, "in", 2024), null);
  assert.equal(flowList(doc, "sideways", 2024), null);
});
