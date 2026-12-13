import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countyRows, ranked, sortRows, topGain, ledeFor, barParts, cellText, ledeLive } from "../js/landing.js";
import * as measure from "../js/measure.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const META = read("../data/meta.json");
const CORE = read("../data/counties.json");

// j, r, i, pop per county; two years.
const FAKE = {
  years: [2023, 2024],
  counties: {
    "00001": { name: "Big Draw County", state: "OH", j: [500, 900], r: [300, 300], i: [200, 200], pop: [1000, 1000] },
    "00002": { name: "Bedroom County", state: "OH", j: [100, 100], r: [400, 500], i: [80, 80], pop: [2000, 2000] },
    "00003": { name: "Even County", state: "OH", j: [100, 100], r: [100, 100], i: [90, 90], pop: [1000, 1000] },
    "00004": { name: "Gone County", state: "AK", j: [100, null], r: [50, null], i: [40, null], pop: [500, 500] },
    "00005": { name: "Small Draw County", state: "OH", j: [150, 150], r: [100, 100], i: [90, 90], pop: [1000, 1000] },
    "00006": { name: "Tie Draw County", state: "OH", j: [150, 150], r: [100, 100], i: [90, 90], pop: [1000, 1000] },
    "00007": { name: "Empty County", state: "OH", j: [5, 5], r: [0, 0], i: [0, 0], pop: [0, 0] },
  },
};
const FAKE_META = { years: [2023, 2024], classes: { change: [-15, -5, 5, 15], outside: [30, 45, 60, 75] } };

test("countyRows derives each figure and keeps nulls for a missing year", () => {
  const rows = countyRows(FAKE, FAKE_META, 2024);
  const byFips = Object.fromEntries(rows.map((r) => [r.fips, r]));
  assert.equal(rows.length, 7);
  assert.deepEqual(
    { change: byFips["00001"].change, per100: byFips["00001"].per100, label: byFips["00001"].label },
    { change: 600, per100: 60, label: "Big Draw County, OH" },
  );
  assert.equal(byFips["00002"].change, -400);
  assert.equal(byFips["00004"].change, null);
  assert.equal(byFips["00004"].per100, null);
  assert.equal(byFips["00007"].jobs_per_res, null);
  assert.equal(byFips["00007"].per100, null);
  assert.equal(byFips["00007"].change, 5);
});

test("ranked lists by people, nulls left out, ties broken by FIPS", () => {
  const { gains, losses } = ranked(countyRows(FAKE, FAKE_META, 2024), 10);
  assert.deepEqual(gains.map((r) => r.fips), ["00001", "00005", "00006", "00007"]);
  assert.deepEqual(losses.map((r) => r.fips), ["00002"]);
  assert.ok(!gains.concat(losses).some((r) => r.fips === "00004" || r.fips === "00003"));
  assert.equal(ranked(countyRows(FAKE, FAKE_META, 2024), 2).gains.length, 2);
});

test("sortRows puts missing values last in both directions", () => {
  const rows = countyRows(FAKE, FAKE_META, 2024);
  const asc = sortRows(rows, "change", "ascending").map((r) => r.fips);
  const desc = sortRows(rows, "change", "descending").map((r) => r.fips);
  assert.equal(asc[asc.length - 1], "00004");
  assert.equal(desc[desc.length - 1], "00004");
  assert.equal(asc[0], "00002");
  assert.equal(desc[0], "00001");
  const per = sortRows(rows, "per100", "descending").map((r) => r.fips);
  assert.deepEqual(per.slice(-2).sort(), ["00004", "00007"]);
  const names = sortRows(rows, "name", "ascending").map((r) => r.name);
  assert.equal(names[0], "Bedroom County");
});

test("topGain is the largest change in people", () => {
  assert.deepEqual(topGain(countyRows(FAKE, FAKE_META, 2024)), { name: "Big Draw County, OH", change: 600 });
  assert.equal(topGain([]), null);
});

test("ledeFor builds the lede from measure.national", () => {
  const n = measure.national(FAKE, 1);
  assert.deepEqual(n.excluded, ["Alaska"]);
  const text = ledeFor(FAKE, FAKE_META, 2024);
  assert.ok(text.startsWith("In 2024, "));
  assert.ok(text.includes("Big Draw County, OH gained the most: about 600 people on a workday."));
  assert.ok(text.endsWith("Excludes Alaska."));
});

test("ledeFor on the real data uses the computed figures", () => {
  const last = META.years[META.years.length - 1];
  const idx = META.years.indexOf(last);
  const n = measure.national(CORE, idx);
  const text = ledeFor(CORE, META, last);
  assert.ok(text.startsWith(`In ${last}, Census job records show about `));
  assert.ok(text.includes(`, ${Math.round(n.share)}% of all workers,`));
  assert.ok(!text.includes("1 in "));
  assert.ok(text.includes(" gained the most: about "));
  assert.ok(text.endsWith("Excludes Alaska and Michigan."));
  assert.ok(!/NaN|undefined|null|about about/.test(text));
  const early = ledeFor(CORE, META, META.years[0]);
  assert.ok(early.endsWith("Excludes Massachusetts."));
  assert.ok(!ledeFor(CORE, META, 2015).includes("Excludes"));
});

test("ledeFor names the states from meta.missing for the year shown", () => {
  // Ruling 15: Massachusetts is missing in 2010 only.
  assert.equal(META.missing["25"].join(), "2010");
  assert.ok(ledeFor(CORE, META, 2010).endsWith(" Excludes Massachusetts."));
  assert.ok(!ledeFor(CORE, META, 2011).includes("Massachusetts"));
});

test("ledeLive mutes the lede while Play runs or a county is open", () => {
  assert.equal(ledeLive({ playing: false, open: false }), "polite");
  assert.equal(ledeLive({ playing: true, open: false }), "off");
  // Play ended with a county open: stay muted until the landing returns.
  assert.equal(ledeLive({ playing: false, open: true }), "off");
  assert.equal(ledeLive({ playing: true, open: true }), "off");
});


test("cellText shows Not available for missing values", () => {
  assert.equal(cellText({ change: null }, "change"), "Not available");
  assert.equal(cellText({ change: -1588 }, "change"), "−1,588");
  assert.equal(cellText({ jobs_per_res: 1.234 }, "jobs_per_res"), "1.23");
  assert.equal(cellText({ jobs_per_res: null }, "jobs_per_res"), "Not available");
  assert.equal(cellText({ outside_share: 47.7 }, "outside_share"), "48%");
  assert.equal(cellText({ state: "OH" }, "state"), "OH");
});

test("barParts splits the track at zero", () => {
  assert.deepEqual(barParts(-50, 100), { side: "bed", start: 25, width: 25 });
  assert.deepEqual(barParts(100, 100), { side: "draw", start: 50, width: 50 });
  assert.deepEqual(barParts(5, 0), { side: "draw", start: 50, width: 0 });
});
