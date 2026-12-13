import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex, find, normalize, labelFor } from "../js/search.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const CORE = read("../data/counties.json");
const ALIASES = read("../data/aliases.json");

const FAKE = {
  years: [2023, 2024],
  counties: {
    "36061": { name: "New York County", state: "NY", pop: [1_600_000, 1_660_000] },
    "36047": { name: "Kings County", state: "NY", pop: [2_600_000, 2_640_000] },
    "11001": { name: "District of Columbia", state: "DC", pop: [680_000, 700_000] },
    "01129": { name: "Washington County", state: "AL", pop: [15_000, 15_100] },
    "41067": { name: "Washington County", state: "OR", pop: [600_000, 610_000] },
    "12001": { name: "Alachua County", state: "FL", pop: [280_000, null] },
    "35013": { name: "Doña Ana County", state: "NM", pop: [220_000, 225_000] },
    "99001": { name: "East Washington County", state: "ZZ", pop: [900_000, 900_000] },
  },
};
const FAKE_ALIASES = { manhattan: "36061", brooklyn: "36047", dc: "11001", "washington dc": "11001" };

test("normalize drops case, accents and punctuation", () => {
  assert.equal(normalize("Doña Ana County, NM"), "dona ana county nm");
  assert.equal(normalize("  Winston-Salem "), "winston salem");
  assert.equal(normalize("D.C."), "d c");
});

test("labelFor writes the county with its state", () => {
  assert.equal(labelFor(FAKE.counties["36061"]), "New York County, NY");
  assert.equal(labelFor(null), "");
});

test("an alias finds its county", () => {
  const index = buildIndex(FAKE, FAKE_ALIASES);
  assert.deepEqual(find(index, "Manhattan"), [{ fips: "36061", label: "New York County, NY" }]);
  assert.deepEqual(find(index, "brook").map((r) => r.fips), ["36047"]);
  assert.equal(find(index, "DC")[0].fips, "11001");
});

test("prefix beats inside, then larger population, then label", () => {
  const index = buildIndex(FAKE, FAKE_ALIASES);
  // "washington dc" is an alias for 11001 and starts with the query, so DC
  // ranks with the prefix matches by population. East Washington matches
  // inside its name, so it comes last although it is the largest.
  assert.deepEqual(find(index, "washington").map((r) => r.fips), ["11001", "41067", "01129", "99001"]);
});

test("a county is listed once even when several fields match", () => {
  const index = buildIndex(FAKE, FAKE_ALIASES);
  const got = find(index, "d");
  assert.equal(new Set(got.map((r) => r.fips)).size, got.length);
});

test("name with state, accents, latest known population", () => {
  const index = buildIndex(FAKE, FAKE_ALIASES);
  assert.deepEqual(find(index, "washington county, or").map((r) => r.fips), ["41067"]);
  assert.deepEqual(find(index, "DOÑA").map((r) => r.fips), ["35013"]);
  assert.deepEqual(find(index, "alachua").map((r) => r.fips), ["12001"]);
});

test("limit, empty query and no match", () => {
  const index = buildIndex(FAKE, FAKE_ALIASES);
  assert.equal(find(index, "county", 2).length, 2);
  assert.deepEqual(find(index, ""), []);
  assert.deepEqual(find(index, " , "), []);
  assert.deepEqual(find(index, "zzzz"), []);
  assert.deepEqual(find(null, "x"), []);
});

test("an alias to a county not in the data is ignored", () => {
  const index = buildIndex(FAKE, { nowhere: "00000" });
  assert.deepEqual(find(index, "nowhere"), []);
});

test("search finds aliases and keeps all matches", () => {
  const index = buildIndex(CORE, ALIASES);
  assert.equal(find(index, "manhattan")[0].fips, "36061");
  assert.equal(find(index, "manhattan")[0].label, "New York County, NY");
  assert.equal(find(index, "dc")[0].fips, "11001");
  assert.equal(find(index, "brooklyn")[0].fips, "36047");

  const washington = find(index, "washington", 40);
  const expected = Object.entries(CORE.counties)
    .filter(([, c]) => c.name === "Washington County")
    .map(([fips]) => fips);
  assert.ok(expected.length >= 30);
  const got = new Set(washington.map((r) => r.fips));
  for (const fips of expected) assert.ok(got.has(fips), `missing ${fips}`);
  for (const r of washington.filter((x) => expected.includes(x.fips))) {
    assert.match(r.label, /^Washington County, [A-Z]{2}$/);
  }
});
