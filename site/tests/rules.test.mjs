import { test } from "node:test";
import assert from "node:assert/strict";
import { nationalLede } from "../js/rules.js";

const BASE = {
  outside: 41_200_000,
  total: 158_000_000,
  share: 26,
  year: 2024,
  top: { name: "New York County, NY", change: 1_312_000 },
  excluded: ["Alaska", "Michigan"],
};

test("nationalLede reads the plan sentence with excluded states", () => {
  assert.equal(
    nationalLede(BASE),
    "In 2024, Census job records show about 41 million U.S. workers, 26% of all workers, working in a county other than the one they live in. " +
      "New York County, NY gained the most: about 1.3 million people on a workday. " +
      "Excludes Alaska and Michigan.",
  );
});

test("nationalLede drops the last sentence when no state is left out", () => {
  const text = nationalLede({ ...BASE, excluded: [] });
  assert.equal(
    text,
    "In 2024, Census job records show about 41 million U.S. workers, 26% of all workers, working in a county other than the one they live in. " +
      "New York County, NY gained the most: about 1.3 million people on a workday.",
  );
  assert.ok(!text.includes("Excludes"));
});

test("nationalLede names one excluded state", () => {
  assert.ok(nationalLede({ ...BASE, excluded: ["Alaska"] }).endsWith(" Excludes Alaska."));
});

test("nationalLede never writes a second about", () => {
  assert.ok(!/about about/.test(nationalLede(BASE)));
});

test("nationalLede leaves out the top sentence with no county gaining", () => {
  const text = nationalLede({ ...BASE, top: null, excluded: [] });
  assert.equal(
    text,
    "In 2024, Census job records show about 41 million U.S. workers, 26% of all workers, working in a county other than the one they live in.",
  );
  assert.equal(nationalLede({ ...BASE, top: { name: "X County, OH", change: 0 }, excluded: [] }), text);
});

test("nationalLede rounds the share to a whole percent", () => {
  const lede = (share) => nationalLede({ ...BASE, share, top: null, excluded: [] });
  assert.ok(lede(26.07).includes(", 26% of all workers,"));
  assert.ok(lede(47.7).includes(", 48% of all workers,"));
  assert.ok(!/1 in/.test(lede(41.3)));
});

test("nationalLede leaves out the share when it is missing", () => {
  const plain = "In 2024, Census job records show about 41 million U.S. workers working in a county other than the one they live in.";
  assert.equal(nationalLede({ ...BASE, share: null, top: null, excluded: [] }), plain);
  const { share, ...noShare } = BASE;
  assert.equal(nationalLede({ ...noShare, top: null, excluded: [] }), plain);
  assert.equal(nationalLede({ ...BASE, share: NaN, top: null, excluded: [] }), plain);
});

test("nationalLede with no data says so and has no NaN or undefined", () => {
  const text = nationalLede({ outside: 0, total: 0, share: null, year: 2024, top: null, excluded: [] });
  assert.equal(text, "Figures for 2024 are not available.");
  const odd = nationalLede({ year: 2030 });
  assert.equal(odd, "Figures for 2030 are not available.");
  assert.ok(!/NaN|undefined|null/.test(odd));
});

// ---------- County detail sentences (Task 9) ----------

import { countyHeadline, rankSentence, notAvailable, missingStateNote, historyTitle, smallNote } from "../js/rules.js";

test("countyHeadline gain", () => {
  assert.equal(
    countyHeadline({ name: "Travis County, TX", year: 2024, change: 120_000, per100: 9.0, cls: 3 }),
    "On a workday in 2024, Travis County, TX gained about 120,000 people from commuting, 9 for every 100 residents.",
  );
});

test("countyHeadline loss", () => {
  assert.equal(
    countyHeadline({ name: "Charles County, MD", year: 2024, change: -31_000, per100: -22.3, cls: 0 }),
    "On a workday in 2024, Charles County, MD lost about 31,000 people from commuting, 22 for every 100 residents.",
  );
});

test("countyHeadline about even gives the size of per 100, never a sign", () => {
  assert.equal(
    countyHeadline({ name: "X", year: 2024, change: -500, per100: -2, cls: 2 }),
    "On a workday in 2024, X stayed about even: commuting changed its population by 2 for every 100 residents.",
  );
  assert.ok(countyHeadline({ name: "X", year: 2024, change: 500, per100: 4.44, cls: 2 }).includes(" by 4.4 for every 100"));
});

test("countyHeadline never writes a second about, and keeps exact small counts", () => {
  const text = countyHeadline({ name: "Loving County, TX", year: 2024, change: 87, per100: 185, cls: 4 });
  assert.equal(text, "On a workday in 2024, Loving County, TX gained 87 people from commuting, 185 for every 100 residents.");
  assert.ok(!/about about/.test(countyHeadline({ name: "X", year: 2024, change: 120_000, per100: 9, cls: 3 })));
});

test("countyHeadline with missing figures says not available, with no NaN or null", () => {
  const text = countyHeadline({ name: "X", year: 2024, change: null, per100: null, cls: null });
  assert.equal(text, "Figures for X are not available for 2024.");
  assert.ok(!/NaN|null|undefined/.test(text));
});

test("rankSentence reads the plan sentence", () => {
  assert.equal(rankSentence({ pct: 92, of: 3061 }), "That is more than 92% of the 3,061 counties with data.");
});

test("rankSentence rounds down, so the claim stays true", () => {
  assert.equal(rankSentence({ pct: 92.9, of: 3061 }), "That is more than 92% of the 3,061 counties with data.");
  assert.equal(rankSentence({ pct: 100, of: 3061 }), "That is the highest of the 3,061 counties with data.");
  assert.equal(rankSentence({ pct: 0, of: 3061 }), "That is the lowest of the 3,061 counties with data.");
  assert.equal(rankSentence({ pct: 0.4, of: 3061 }), "That is near the bottom of the 3,061 counties with data.");
  assert.equal(rankSentence({ pct: null, of: 1 }), "");
});

test("notAvailable names the last year with figures", () => {
  assert.equal(
    notAvailable({ name: "Anchorage Municipality, AK", year: 2024, last: 2016 }),
    "Figures for Anchorage Municipality, AK are not available for 2024. The last year with figures is 2016.",
  );
  assert.equal(
    notAvailable({ name: "X", year: 2010, first: 2012 }),
    "Figures for X are not available for 2010. The first year with figures is 2012.",
  );
  assert.equal(notAvailable({ name: "X", year: 2024 }), "Figures for X are not available for 2024.");
});

test("note for missing-state commuters names the state and the share", () => {
  assert.equal(
    missingStateNote({ name: "Lucas County, OH", year: 2023, share: 0.147, states: ["Michigan"], shareStates: ["Michigan", "Alaska"] }),
    "Commutes between Lucas County, OH and Michigan are left out for 2023, because Michigan has no LODES data that year. " +
      "In the last years with data, 15% of its residents who worked outside the county worked in Michigan or Alaska.",
  );
  assert.ok(
    missingStateNote({ name: "X", year: 2023, share: 0.05, states: ["Alaska", "Michigan"] }).startsWith(
      "Commutes between X and Alaska or Michigan are left out for 2023, because neither state has LODES data that year.",
    ),
  );
  assert.equal(missingStateNote({ name: "X", year: 2023, share: 0.05, states: [] }), "");
  // A closed gap names its own reference year, and the share is for that state alone.
  assert.equal(
    missingStateNote({ name: "X", year: 2010, share: 0.3, states: ["Massachusetts"], when: "In 2011, the first year after the gap" }),
    "Commutes between X and Massachusetts are left out for 2010, because Massachusetts has no LODES data that year. " +
      "In 2011, the first year after the gap, 30% of its residents who worked outside the county worked in Massachusetts.",
  );
});

test("historyTitle compares the first and last years with figures", () => {
  assert.equal(
    historyTitle({ name: "Travis County, TX", first: { year: 2010, change: 131_000 }, last: { year: 2024, change: 293_700 } }),
    "Travis County, TX gained about 130,000 people on a workday in 2010 and about 290,000 in 2024.",
  );
  assert.equal(
    historyTitle({ name: "X", first: { year: 2010, change: -2_100 }, last: { year: 2024, change: 1_040 } }),
    "X lost about 2,100 people on a workday in 2010 and gained about 1,000 in 2024.",
  );
  assert.equal(
    historyTitle({ name: "X", first: { year: 2016, change: 50 }, last: { year: 2016, change: 50 } }),
    "X gained 50 people on a workday in 2016, the only year with figures.",
  );
});

test("smallNote applies under 10,000 residents", () => {
  assert.equal(
    smallNote({ name: "Loving County, TX", pop: 47 }),
    "Loving County, TX has fewer than 10,000 residents. With numbers this small, the noise the Census Bureau adds to LODES can move its figures a lot.",
  );
  assert.equal(smallNote({ name: "X", pop: 10_000 }), "");
  assert.equal(smallNote({ name: "X", pop: 47, per100: 100 }), smallNote({ name: "X", pop: 47 }));
  assert.ok(smallNote({ name: "X", pop: 47, per100: -100.5 }).endsWith(" With so few residents, a few hundred commuters move this figure a long way."));
  assert.ok(smallNote({ name: "X", pop: 47, per100: 446.8 }).endsWith("move this figure a long way."));
  assert.equal(smallNote({ name: "X", pop: null }), "");
});

test("county sentences have no em dash", () => {
  const all = [
    countyHeadline({ name: "X", year: 2024, change: 120_000, per100: 9, cls: 3 }),
    rankSentence({ pct: 50, of: 100 }),
    missingStateNote({ name: "X", year: 2023, share: 0.05, states: ["Michigan"] }),
  ].join(" ");
  assert.ok(!all.includes("—"));
});
