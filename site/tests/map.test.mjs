import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  fillFor,
  changeLabels,
  outsideLabels,
  valueFor,
  hoverText,
  sliderRange,
  classSummary,
} from "../js/map.js";
import { derive } from "../js/measure.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const META = JSON.parse(read("../data/meta.json"));
const CORE = JSON.parse(read("../data/counties.json"));
const CUTS = META.classes.change;
const BREAKS = META.classes.outside;

test("fillFor maps each change class to its color token", () => {
  const [c1, c2, c3, c4] = CUTS;
  assert.equal(fillFor(c1 - 0.1, CUTS, "change"), "--bed-2");
  assert.equal(fillFor(c1, CUTS, "change"), "--bed-1");
  assert.equal(fillFor(c2 - 0.1, CUTS, "change"), "--bed-1");
  assert.equal(fillFor(c2, CUTS, "change"), "--even");
  assert.equal(fillFor(0, CUTS, "change"), "--even");
  assert.equal(fillFor(c3, CUTS, "change"), "--even");
  assert.equal(fillFor(c3 + 0.1, CUTS, "change"), "--draw-1");
  assert.equal(fillFor(c4, CUTS, "change"), "--draw-1");
  assert.equal(fillFor(c4 + 0.1, CUTS, "change"), "--draw-2");
});

test("fillFor uses the sequential set in the outside view", () => {
  const [b1, b2, b3, b4] = BREAKS;
  assert.equal(fillFor(0, BREAKS, "outside"), "--out-0");
  assert.equal(fillFor(b1, BREAKS, "outside"), "--out-0");
  assert.equal(fillFor(b1 + 0.1, BREAKS, "outside"), "--out-1");
  assert.equal(fillFor(b2, BREAKS, "outside"), "--out-1");
  assert.equal(fillFor(b3, BREAKS, "outside"), "--out-2");
  assert.equal(fillFor(b4, BREAKS, "outside"), "--out-3");
  assert.equal(fillFor(b4 + 0.1, BREAKS, "outside"), "--out-4");
  assert.equal(fillFor(100, BREAKS, "outside"), "--out-4");
});

test("fillFor gives --na for a missing value in either view", () => {
  for (const [view, cuts] of [["change", CUTS], ["outside", BREAKS]]) {
    assert.equal(fillFor(null, cuts, view), "--na");
    assert.equal(fillFor(undefined, cuts, view), "--na");
    assert.equal(fillFor(NaN, cuts, view), "--na");
  }
});

test("class labels come from the cuts in meta", () => {
  assert.deepEqual(changeLabels([-15, -5, 5, 15]), [
    "Under −15",
    "−15 to under −5",
    "−5 to 5",
    "Over 5 to 15",
    "Over 15",
  ]);
  assert.deepEqual(outsideLabels([30, 45, 60, 75]), [
    "30% or under",
    "Over 30% to 45%",
    "Over 45% to 60%",
    "Over 60% to 75%",
    "Over 75%",
  ]);
  assert.equal(changeLabels([-20, -10, 10, 20])[4], "Over 20");
});

const yi = (y) => CORE.years.indexOf(y);

test("valueFor gives per 100 or share outside from measure.derive", () => {
  const t = CORE.counties["48453"];
  const k = yi(2024);
  const d = derive(t.j[k], t.r[k], t.i[k], t.pop[k], META.classes);
  assert.equal(valueFor(CORE, "48453", 2024, "change"), d.per100);
  assert.equal(valueFor(CORE, "48453", 2024, "outside"), d.outside_share);
  assert.ok(d.per100 > 0);
});

test("valueFor is null for a missing state year, an unknown county or year", () => {
  assert.equal(valueFor(CORE, "02020", 2024, "change"), null);
  assert.equal(valueFor(CORE, "02020", 2024, "outside"), null);
  assert.equal(typeof valueFor(CORE, "02020", 2016, "change"), "number");
  assert.equal(valueFor(CORE, "99999", 2024, "change"), null);
  assert.equal(valueFor(CORE, "48453", 1999, "change"), null);
});

test("hoverText names the county, the value and the class", () => {
  const place = { name: "Travis County", state: "TX" };
  assert.deepEqual(hoverText(place, 22.3, "change", CUTS, 2024), {
    place: "Travis County, TX",
    value: "+22 per 100 residents on a workday",
    label: "Strong draw",
  });
  assert.deepEqual(hoverText(place, -9.44, "change", CUTS, 2024), {
    place: "Travis County, TX",
    value: "−9.4 per 100 residents on a workday",
    label: "Bedroom",
  });
  assert.equal(hoverText(place, 0.02, "change", CUTS, 2024).value, "0 per 100 residents on a workday");
  assert.deepEqual(hoverText(place, 47.7, "outside", BREAKS, 2024), {
    place: "Travis County, TX",
    value: "48% of working residents work outside the county",
    label: "Over 45% to 60%",
  });
});

test("hoverText says not available, with no NaN or undefined", () => {
  const t = hoverText({ name: "Anchorage Municipality", state: "AK" }, null, "change", CUTS, 2024);
  assert.deepEqual(t, { place: "Anchorage Municipality, AK", value: "Not available for 2024", label: "" });
  const u = hoverText(undefined, undefined, "outside", BREAKS, 2024);
  assert.equal(u.place, "Unknown county");
  for (const s of Object.values(u)) assert.doesNotMatch(s, /NaN|undefined/);
});

test("sliderRange runs from the first to the latest year in meta", () => {
  assert.deepEqual(sliderRange(META), { min: 2010, max: META.years[META.years.length - 1] });
  assert.deepEqual(sliderRange({ years: [2012, 2013, 2025] }), { min: 2012, max: 2025 });
});

test("classSummary counts counties per class in plain words", () => {
  assert.equal(
    classSummary([1, 2, 3000, 40, 5], "change", CUTS),
    "1 strong bedroom, 2 bedroom, 3,000 about even, 40 draw, 5 strong draw",
  );
  assert.equal(
    classSummary([10, 20, 30, 40, 50], "outside", BREAKS),
    "10 at 30% or under, 20 at over 30% to 45%, 30 at over 45% to 60%, 40 at over 60% to 75%, 50 at over 75%",
  );
});
