import { test } from "node:test";
import assert from "node:assert/strict";
import { countTick, printWidth, spreadLabels } from "../js/charts/common.js";
import { historyRows, REMOTE, extentOf } from "../js/charts/history.js";
import { rankValues, stripDomain, quantile, per100Tick } from "../js/charts/rank.js";

test("countTick writes short axis labels with a true minus sign", () => {
  assert.equal(countTick(0), "0");
  assert.equal(countTick(500), "500");
  assert.equal(countTick(1500), "1.5k");
  assert.equal(countTick(50_000), "50k");
  assert.equal(countTick(-20_000), "−20k");
  assert.equal(countTick(1_200_000), "1.2M");
});

test("printWidth is a share of the printed width", () => {
  assert.equal(printWidth(500, 1000), 350);
  assert.equal(printWidth(0, 1000), 0);
});

test("spreadLabels pushes labels apart inside the plot", () => {
  const items = spreadLabels([{ y: 10 }, { y: 12 }, { y: 100 }], 14, 0, 100);
  assert.ok(items[1].y - items[0].y >= 14);
  assert.ok(items[2].y <= 100);
});

const COUNTY = { j: [500, null, 900], r: [300, null, 300], i: [200, null, 200], pop: [1000, 1000, 1000] };

test("historyRows derives commute in, commute out and change, null where missing", () => {
  assert.deepEqual(historyRows(COUNTY, [2010, 2011, 2012]), [
    { year: 2010, cin: 300, cout: 100, change: 200 },
    { year: 2011, cin: null, cout: null, change: null },
    { year: 2012, cin: 700, cout: 100, change: 600 },
  ]);
  assert.deepEqual(historyRows(null, [2010]), [{ year: 2010, cin: null, cout: null, change: null }]);
});

test("the 2020 note reads the remote-work limit", () => {
  assert.equal(REMOTE.year, 2020);
  assert.equal(REMOTE.label, "Remote workers count at their employer's address");
});

test("extentOf always takes in zero", () => {
  assert.deepEqual(extentOf(historyRows(COUNTY, [2010, 2011, 2012])), [0, 700]);
  assert.deepEqual(extentOf([{ year: 2010, cin: 5, cout: 50, change: -45 }]), [-45, 50]);
  assert.deepEqual(extentOf([{ year: 2010, cin: null, cout: null, change: null }]), [0, 1]);
});

const CORE = {
  years: [2023, 2024],
  counties: {
    a: { j: [200, 200], r: [100, 100], i: [50, 50], pop: [1000, 1000] },
    b: { j: [100, null], r: [100, null], i: [50, null], pop: [1000, 1000] },
    c: { j: [100, 100], r: [300, 300], i: [50, 50], pop: [0, 1000] },
  },
};

test("rankValues maps each county with figures to its per 100", () => {
  const v2024 = rankValues(CORE, 2024);
  assert.deepEqual([...v2024.keys()].sort(), ["a", "c"]);
  assert.equal(v2024.get("a"), 10);
  assert.equal(v2024.get("c"), -20);
  // A population of 0 leaves the county out.
  assert.deepEqual([...rankValues(CORE, 2023).keys()].sort(), ["a", "b"]);
  assert.equal(rankValues(CORE, 1999).size, 0);
});

test("quantile and stripDomain clip to the middle 95% and keep zero", () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  const values = Array.from({ length: 101 }, (_, k) => k - 50);
  const [lo, hi] = stripDomain(values);
  assert.ok(lo <= -45 && lo >= -50);
  assert.ok(hi >= 45 && hi <= 50);
  assert.equal(stripDomain([5, 6, 7])[0], 0);
});

test("per100Tick signs the axis labels", () => {
  assert.equal(per100Tick(0), "0");
  assert.equal(per100Tick(20), "+20");
  assert.equal(per100Tick(-10), "−10");
});
