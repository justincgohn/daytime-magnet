import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flowRows, summary, figureItems, lastYearWith, michiganBreak, historyText } from "../js/detail.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const META = read("../data/meta.json");
const CORE = read("../data/counties.json");

const CLASSES = { change: [-15, -5, 5, 15], outside: [30, 45, 60, 75] };

// Three years. "02001" loses its data after the first year, as Alaska does.
// "39001" has a missing-state share and sits beside Michigan.
const FAKE = {
  years: [2016, 2017, 2023],
  counties: {
    "02001": { name: "Gone Borough", state: "AK", j: [900, null, null], r: [800, null, null], i: [700, null, null], pop: [5000, 5000, 5000] },
    "26001": { name: "Lake County", state: "MI", j: [100, 100, null], r: [100, 100, null], i: [50, 50, null], pop: [9000, 9000, 9000] },
    "39001": { name: "Border County", state: "OH", j: [2000, 2000, 2000], r: [3000, 3000, 3000], i: [1000, 1000, 1000], pop: [20000, 20000, 20000], ms_share: 0.147 },
    "39003": { name: "Draw County", state: "OH", j: [5000, 5000, 5000], r: [3000, 3000, 3000], i: [2000, 2000, 2000], pop: [20000, 20000, 20000] },
    "39005": { name: "Tiny County", state: "OH", j: [300, 300, 300], r: [100, 100, 100], i: [50, 50, 50], pop: [800, 800, 800] },
  },
};
// "39007" commutes a little to Michigan, under the 2% flag.
const FAR = { ...FAKE, counties: { ...FAKE.counties, "39007": { name: "Far County", state: "OH", j: [2000, 2000, 2000], r: [3000, 3000, 3000], i: [1000, 1000, 1000], pop: [20000, 20000, 20000], ms_share: 0.019 } } };
const FAKE_META = {
  years: [2016, 2017, 2023],
  classes: CLASSES,
  missing: { "02": [2017, 2023], "26": [2023] },
};

test("small flows fold into all other", () => {
  const list = [["a", 500], ["b", 300], ["c", 9], ["d", 5]];
  const { rows, other } = flowRows(list, 1000);
  assert.deepEqual(rows, [["a", 500, 50], ["b", 300, 30]]);
  assert.equal(other, 200);
});

test("flowRows shows at most ten and folds the rest", () => {
  const list = Array.from({ length: 15 }, (_, k) => [`c${k}`, 100 - k]);
  const total = 2000;
  const { rows, other } = flowRows(list, total);
  assert.equal(rows.length, 10);
  const shown = rows.reduce((s, r) => s + r[1], 0);
  assert.equal(other, total - shown);
  assert.equal(flowRows(list, total, 10, 3).rows.length, 3);
});

test("flowRows with no list or no total gives no shares", () => {
  assert.deepEqual(flowRows(null, 100), { rows: [], other: 100 });
  const { rows, other } = flowRows([["a", 50]], null);
  assert.deepEqual(rows, [["a", 50, null]]);
  assert.equal(other, null);
  assert.equal(flowRows([["a", 50]], 40).other, 0);
});

test("detail shows not available with last year", () => {
  const s = summary({ counties: FAKE, meta: FAKE_META, fips: "02001", year: 2023 });
  assert.equal(s.available, false);
  assert.equal(s.headline, "Figures for Gone Borough, AK are not available for 2023. The last year with figures is 2016.");
  assert.equal(s.rank, "");
  assert.deepEqual(s.notes, []);
  assert.equal(lastYearWith(FAKE.counties["02001"], FAKE.years), 2016);
});

test("detail headline and rank for a county with data", () => {
  const s = summary({ counties: FAKE, meta: FAKE_META, fips: "39003", year: 2023 });
  assert.equal(s.available, true);
  // change = 2000, per100 = 10, Draw.
  assert.equal(s.headline, "On a workday in 2023, Draw County, OH gained about 2,000 people from commuting, 10 for every 100 residents.");
  // Three counties with data in 2023 at -5, +10 and +25 per 100; Draw County
  // is above one of the two others.
  assert.equal(s.rank, "That is more than 50% of the 3 counties with data.");
  assert.equal(summary({ counties: FAKE, meta: FAKE_META, fips: "39005", year: 2023 }).rank, "That is the highest of the 3 counties with data.");
});

test("note for missing-state commuters", () => {
  const s = summary({ counties: FAKE, meta: FAKE_META, fips: "39001", year: 2023 });
  assert.ok(
    s.notes.includes(
      "Commutes between Border County, OH and Michigan are left out for 2023, because Michigan has no LODES data that year. " +
        "In the last years with data, 15% of its residents who worked outside the county worked in Michigan or Alaska.",
    ),
  );
  // 2016 has every state, so no note.
  assert.deepEqual(summary({ counties: FAKE, meta: FAKE_META, fips: "39001", year: 2016 }).notes, []);
  // 2017 is missing only Alaska, not Michigan, so no note.
  assert.ok(!summary({ counties: FAKE, meta: FAKE_META, fips: "39001", year: 2017 }).notes.some((n) => n.startsWith("Commutes")));
  // Under the 2% flag, no note.
  assert.ok(!summary({ counties: FAR, meta: FAKE_META, fips: "39007", year: 2023 }).notes.some((n) => n.startsWith("Commutes")));
  // The real data: Lucas County has no note in 2019 (only Alaska missing) and one in 2023.
  assert.ok(!summary({ counties: CORE, meta: META, fips: "39095", year: 2019 }).notes.some((n) => n.startsWith("Commutes")));
  assert.ok(summary({ counties: CORE, meta: META, fips: "39095", year: 2023 }).notes.some((n) => n.startsWith("Commutes")));
  // A county without the flag never gets it.
  assert.ok(!summary({ counties: FAKE, meta: FAKE_META, fips: "39003", year: 2023 }).notes.some((n) => n.startsWith("Commutes")));
});

test("small-number note under 10,000 residents", () => {
  const s = summary({ counties: FAKE, meta: FAKE_META, fips: "39005", year: 2023 });
  assert.ok(s.notes.some((n) => n.startsWith("Tiny County, OH has fewer than 10,000 residents.")));
});

test("figureItems gives the seven key figures in spec order", () => {
  const items = figureItems(FAKE.counties["39003"], 2, CLASSES);
  assert.deepEqual(items.map((i) => i.label), [
    "Jobs in the county",
    "Working residents",
    "Commute in",
    "Commute out",
    "Workday change",
    "Per 100 residents",
    "Jobs per working resident",
  ]);
  assert.deepEqual(items.map((i) => i.value), ["5,000", "3,000", "3,000", "1,000", "+2,000", "+10", "1.67"]);
  assert.deepEqual(figureItems(FAKE.counties["02001"], 2, CLASSES), []);
});

test("the real data: Travis County 2024 reads as a draw with a rank", () => {
  const s = summary({ counties: CORE, meta: META, fips: "48453", year: 2024 });
  assert.ok(s.headline.startsWith("On a workday in 2024, Travis County, TX gained about 290,000 people from commuting, 21 for every 100 residents."));
  assert.match(s.rank, /^That is more than \d+% of the 3,0\d\d counties with data\.$/);
});

test("the real data: Anchorage 2024 is not available, last year 2016", () => {
  const s = summary({ counties: CORE, meta: META, fips: "02020", year: 2024 });
  assert.equal(s.headline, "Figures for Anchorage Municipality, AK are not available for 2024. The last year with figures is 2016.");
  assert.equal(s.yearLink.year, 2016);
  assert.equal(`${s.yearLink.before}${s.yearLink.year}${s.yearLink.after}`, s.headline);
});

test("summary gives no year link when the county has figures", () => {
  const s = summary({ counties: CORE, meta: META, fips: "48453", year: 2024 });
  assert.equal(s.yearLink, null);
});

test("the Michigan note names Michigan only, even when Alaska is also missing", () => {
  const s = summary({ counties: FAKE, meta: FAKE_META, fips: "39001", year: 2023 });
  const note = s.notes.find((n) => n.startsWith("Commutes between"));
  assert.ok(note.startsWith("Commutes between Border County, OH and Michigan are left out for 2023, because Michigan has no LODES data that year."), note);
});

test("the real data: Lucas County 2023 carries the missing-state note", () => {
  const s = summary({ counties: CORE, meta: META, fips: "39095", year: 2023 });
  assert.ok(s.notes.some((n) => n.startsWith("Commutes between Lucas County, OH and Michigan are left out for 2023")));
});

test("michiganBreak is Michigan's first missing year for a flagged county only", () => {
  assert.equal(michiganBreak(FAKE.counties["39001"], FAKE_META), 2023);
  assert.equal(michiganBreak(FAR.counties["39007"], FAKE_META), null);
  assert.equal(michiganBreak(FAKE.counties["39003"], FAKE_META), null);
  assert.equal(michiganBreak(CORE.counties["39095"], META), 2022);
});

test("the history text for a flagged county stops the title before Michigan goes missing", () => {
  const t = historyText({ county: FAKE.counties["39001"], meta: FAKE_META, name: "Border County, OH" });
  assert.equal(t.last.year, 2017);
  assert.equal(t.title, "Border County, OH lost about 1,000 people on a workday in 2016 and about 1,000 in 2017.");
  assert.ok(t.dek.endsWith(" Commuting to and from Michigan is left out from 2023 on, so the lines step down there."));
  assert.deepEqual(t.breaks, [{ year: 2023, label: "Michigan data missing from here on" }]);
  assert.ok(t.aria.includes("Commuting to and from Michigan is left out from 2023 on, so the lines step down there."));
});

test("the history text for an unflagged county is unchanged", () => {
  const t = historyText({ county: FAKE.counties["39003"], meta: FAKE_META, name: "Draw County, OH" });
  assert.equal(t.last.year, 2023);
  assert.deepEqual(t.breaks, []);
  assert.ok(!t.dek.includes("Michigan"));
  assert.ok(!t.aria.includes("Michigan"));
});

test("the real data: Lucas County's history title ends in 2021", () => {
  const t = historyText({ county: CORE.counties["39095"], meta: META, name: "Lucas County, OH" });
  assert.match(t.title, /^Lucas County, OH gained about [\d,]+ people on a workday in 2010 and .+ in 2021\.$/);
  assert.ok(t.dek.includes("Commuting to and from Michigan is left out from 2022 on, so the lines step down there."));
  assert.deepEqual(t.breaks, [{ year: 2022, label: "Michigan data missing from here on" }]);
});

// Ruling 15: Massachusetts 2010 is a missing state year. "25017" has no
// figures in 2010. "33011" sent 30% of its out-commuters to Massachusetts in
// 2011, the year after the gap.
const MA = {
  years: [2010, 2011, 2023],
  counties: {
    "02001": { name: "Gone Borough", state: "AK", j: [900, null, null], r: [800, null, null], i: [700, null, null], pop: [5000, 5000, 5000] },
    "25017": { name: "Middlesex County", state: "MA", j: [null, 900, 900], r: [null, 800, 800], i: [null, 700, 700], pop: [9000, 9000, 9000] },
    "26001": { name: "Lake County", state: "MI", j: [100, 100, null], r: [100, 100, null], i: [50, 50, null], pop: [9000, 9000, 9000] },
    "33011": { name: "Hillsborough County", state: "NH", j: [2000, 2000, 2000], r: [3000, 3000, 3000], i: [1000, 1000, 1000], pop: [20000, 20000, 20000], gap_share: { 25: 0.3 } },
    "39001": { name: "Border County", state: "OH", j: [2000, 2000, 2000], r: [3000, 3000, 3000], i: [1000, 1000, 1000], pop: [20000, 20000, 20000], ms_share: 0.147 },
  },
};
const MA_META = { years: [2010, 2011, 2023], classes: CLASSES, missing: { "02": [2011, 2023], 25: [2010], 26: [2023] } };

test("a Massachusetts county in 2010 is not available, with 2011 as the first year", () => {
  const s = summary({ counties: MA, meta: MA_META, fips: "25017", year: 2010 });
  assert.equal(s.available, false);
  assert.equal(s.headline, "Figures for Middlesex County, MA are not available for 2010. The first year with figures is 2011.");
  assert.equal(summary({ counties: MA, meta: MA_META, fips: "25017", year: 2011 }).available, true);
});

test("a Massachusetts county's history shows 2010 as a gap, with no Michigan break", () => {
  const county = MA.counties["25017"];
  const t = historyText({ county, meta: MA_META, name: "Middlesex County, MA" });
  assert.equal(t.rows[0].year, 2010);
  assert.equal(t.rows[0].change, null);
  assert.equal(t.rows[1].change, 100);
  assert.equal(t.first.year, 2011);
  assert.deepEqual(t.breaks, []);
  assert.ok(!t.dek.includes("Michigan"));
  assert.equal(michiganBreak(county, MA_META), null);
});

test("Massachusetts' neighbors get the note in 2010 only", () => {
  const s = summary({ counties: MA, meta: MA_META, fips: "33011", year: 2010 });
  assert.ok(
    s.notes.includes(
      "Commutes between Hillsborough County, NH and Massachusetts are left out for 2010, because Massachusetts has no LODES data that year. " +
        "In 2011, the first year after the gap, 30% of its residents who worked outside the county worked in Massachusetts.",
    ),
  );
  assert.ok(!summary({ counties: MA, meta: MA_META, fips: "33011", year: 2011 }).notes.some((n) => n.startsWith("Commutes")));
  assert.ok(!summary({ counties: MA, meta: MA_META, fips: "33011", year: 2023 }).notes.some((n) => n.startsWith("Commutes")));
  // The Michigan neighbor gets no note for the Massachusetts gap, and keeps its own.
  assert.ok(!summary({ counties: MA, meta: MA_META, fips: "39001", year: 2010 }).notes.some((n) => n.startsWith("Commutes")));
  assert.ok(summary({ counties: MA, meta: MA_META, fips: "39001", year: 2023 }).notes.some((n) => n.includes("worked in Michigan or Alaska.")));
});

test("the real data: Middlesex County, MA in 2010", () => {
  const s = summary({ counties: CORE, meta: META, fips: "25017", year: 2010 });
  assert.equal(s.available, false);
  assert.equal(s.headline, "Figures for Middlesex County, MA are not available for 2010. The first year with figures is 2011.");
  const county = CORE.counties["25017"];
  const t = historyText({ county, meta: META, name: "Middlesex County, MA" });
  assert.equal(t.rows[0].change, null);
  assert.ok(t.rows.slice(1).every((r) => typeof r.change === "number"));
  assert.deepEqual(t.breaks, []);
  // Some neighbor of Massachusetts carries the flag, and gets the note in 2010.
  const flagged = Object.entries(CORE.counties).filter(([, c]) => c.gap_share && c.gap_share["25"] >= 0.02);
  assert.ok(flagged.length > 0);
  const [fips] = flagged[0];
  assert.ok(summary({ counties: CORE, meta: META, fips, year: 2010 }).notes.some((n) => n.includes("Massachusetts has no LODES data")));
});

test("a tiny county with a figure over 100 per 100 gets the extra sentence", () => {
  const extra = "With so few residents, a few hundred commuters move this figure a long way.";
  for (const fips of ["15005", "48301"]) {
    const s = summary({ counties: CORE, meta: META, fips, year: 2024 });
    assert.ok(Math.abs(s.figures.per100) > 100, fips);
    assert.ok(s.notes.some((n) => n.endsWith(extra)), fips);
  }
});
