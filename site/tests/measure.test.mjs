import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as measure from "../js/measure.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const CASES = JSON.parse(read("../../shared/measure-cases.json"));
const META = JSON.parse(read("../data/meta.json"));
const CORE = JSON.parse(read("../data/counties.json"));
const CLASSES = { change: CASES.change_cuts, outside: CASES.outside_cuts };

function close(got, want, key) {
  if (want === null) {
    assert.equal(got, null, key);
    return;
  }
  assert.equal(typeof got, "number", `${key} is ${got}`);
  assert.ok(Math.abs(got - want) <= 1e-9 + 1e-9 * Math.abs(want), `${key}: ${got} vs ${want}`);
}

for (const c of CASES.counties) {
  test(`derive case ${c.name}`, () => {
    const { j, r, i, pop } = c.inputs;
    const got = measure.derive(j, r, i, pop, CLASSES);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(c.expected).sort());
    for (const [k, want] of Object.entries(c.expected)) close(got[k], want, k);
  });
}

test("the case file cuts match the site's meta.json", () => {
  assert.deepEqual(CASES.change_cuts, META.classes.change);
  assert.deepEqual(CASES.outside_cuts, META.classes.outside);
});

test("change classes follow the cases", () => {
  for (const [x, want] of CASES.classify) assert.equal(measure.classOf(x, CASES.change_cuts), want, `classOf(${x})`);
});

test("outside classes send a value on a break to the lower class", () => {
  for (const [x, want] of CASES.outside_classify) {
    assert.equal(measure.outsideClassOf(x, CASES.outside_cuts), want, `outsideClassOf(${x})`);
  }
});

test("outside breaks come from the argument, not the code", () => {
  assert.equal(measure.outsideClassOf(40, [10, 20, 30, 50]), 3);
  assert.equal(measure.outsideClassOf(40, [30, 45, 60, 75]), 1);
});

test("measure handles nulls", () => {
  for (const x of [null, undefined, NaN]) {
    assert.equal(measure.classOf(x, CASES.change_cuts), null);
    assert.equal(measure.outsideClassOf(x, CASES.outside_cuts), null);
    for (const args of [[x, 5, 2, 100], [5, x, 2, 100], [5, 5, x, 100]]) {
      for (const v of Object.values(measure.derive(...args, CLASSES))) assert.equal(v, null);
    }
  }
  // Population 0 or missing: counts stand, per 100 and its class are null.
  for (const pop of [0, null, undefined]) {
    const d = measure.derive(500, 400, 300, pop, CLASSES);
    assert.equal(d.change, 100);
    assert.equal(d.per100, null);
    assert.equal(d.cls, null);
  }
  // No output of derive is ever NaN or undefined.
  const cases = [[null, null, null, null], [0, 0, 0, 0], [5, 0, 0, 10], [undefined, 1, 1, 1], [3, 3, 3, NaN]];
  for (const args of cases) {
    for (const [k, v] of Object.entries(measure.derive(...args, CLASSES))) {
      assert.ok(v === null || Number.isFinite(v), `${k} for ${args}: ${v}`);
    }
  }
  // Without classes the counts still work and the classes are null.
  const bare = measure.derive(60000, 40000, 30000, 100000);
  assert.equal(bare.change, 20000);
  assert.equal(bare.cls, null);
  assert.equal(bare.outside_cls, null);
});

test("rank counts from the top and gives the share of others below", () => {
  const values = { a: 10, b: 5, c: 5, d: -3, e: null, f: 20 };
  assert.deepEqual(measure.rank("f", values), { rank: 1, of: 5, pct: 100 });
  assert.deepEqual(measure.rank("a", values), { rank: 2, of: 5, pct: 75 });
  assert.deepEqual(measure.rank("b", values), { rank: 3, of: 5, pct: 25 });
  assert.deepEqual(measure.rank("c", values), { rank: 3, of: 5, pct: 25 });
  assert.deepEqual(measure.rank("d", values), { rank: 5, of: 5, pct: 0 });
  assert.equal(measure.rank("e", values), null);
  assert.equal(measure.rank("zz", values), null);
  assert.deepEqual(measure.rank("x", { x: 4 }), { rank: 1, of: 1, pct: null });
  assert.deepEqual(measure.rank("a", new Map([["a", 1], ["b", 2], ["c", null]])), { rank: 2, of: 2, pct: 0 });
});

const FAKE = {
  "01001": { name: "A", state: "AL", j: [10, 10], r: [100, 100], i: [60, 70], pop: [1, 1] },
  "01003": { name: "B", state: "AL", j: [10, 10], r: [50, 50], i: [20, 25], pop: [1, 1] },
  "02020": { name: "C", state: "AK", j: [5, null], r: [30, null], i: [10, null], pop: [1, 1] },
  "26115": { name: "D", state: "MI", j: [5, null], r: [20, null], i: [10, null], pop: [1, 1] },
  "39095": { name: "E", state: "OH", j: [9, 9], r: [40, 40], i: [30, 30], pop: [1, 1] },
};

test("national sums counties with data and does not hard-code the share", () => {
  const n0 = measure.national(FAKE, 0);
  assert.equal(n0.total, 240);
  assert.equal(n0.outside, 40 + 30 + 20 + 10 + 10);
  assert.equal(n0.oneIn, Math.round(240 / 110));
  assert.equal(n0.share, (110 / 240) * 100);
  assert.deepEqual(n0.excluded, []);
});

test("national excludes missing states and names them", () => {
  const n1 = measure.national(FAKE, 1);
  assert.equal(n1.total, 190);
  assert.equal(n1.outside, 30 + 25 + 10);
  assert.equal(n1.oneIn, Math.round(190 / 65));
  assert.equal(n1.share, (65 / 190) * 100);
  assert.deepEqual(n1.excluded, ["Alaska", "Michigan"]);
  // Accepts the whole counties.json document too.
  assert.deepEqual(measure.national({ years: [1, 2], counties: FAKE }, 1), n1);
  // Nothing outside the county: oneIn is null and the share is 0.
  const none = measure.national({ x: { name: "X", state: "OH", j: [1], r: [5], i: [5], pop: [1] } }, 0);
  assert.equal(none.oneIn, null);
  assert.equal(none.share, 0);
  // No working residents at all: share is null, not NaN.
  const empty = measure.national({ x: { name: "X", state: "OH", j: [1], r: [null], i: [null], pop: [1] } }, 0);
  assert.equal(empty.total, 0);
  assert.equal(empty.share, null);
});

test("national on the real data names Alaska and Michigan when they are missing", () => {
  const last = CORE.years.length - 1;
  const n = measure.national(CORE.counties, last);
  assert.deepEqual(n.excluded, ["Alaska", "Michigan"]);
  const early = measure.national(CORE.counties, 0);
  assert.deepEqual(early.excluded, ["Massachusetts"]);
  assert.deepEqual(measure.national(CORE.counties, 5).excluded, []);
  for (const idx of [0, 11, last]) {
    const m = measure.national(CORE.counties, idx);
    const share = m.outside / m.total;
    assert.ok(share > 0.4 && share < 0.55, `share ${share} in ${CORE.years[idx]}`);
    assert.equal(m.oneIn, Math.round(m.total / m.outside));
    assert.equal(m.share, share * 100);
  }
});

test("yearIndex finds a year and returns -1 for a year not loaded", () => {
  assert.equal(measure.yearIndex(CORE.years, 2010), 0);
  assert.equal(measure.yearIndex(CORE.years, 1999), -1);
});
