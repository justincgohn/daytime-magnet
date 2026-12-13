import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as state from "../js/state.js";
import * as cite from "../js/cite.js";

const meta = { years: [2010, 2016, 2019, 2024] };
const counties = {
  years: [2010, 2016, 2019, 2024],
  counties: {
    "48453": { name: "Travis County", state: "TX" },
    "02020": { name: "Anchorage Municipality", state: "AK" },
  },
};
const loc = (search = "", hash = "") => ({ search, hash });
const read = (search) => state.read(loc(search), meta, counties);

test("state reads good and bad links", () => {
  assert.deepEqual(read("?county=48453&year=2019&view=outside&flow=out"), {
    fips: "48453",
    year: 2019,
    view: "outside",
    flow: "out",
  });
  assert.deepEqual(read("?county=99999"), { fips: null, year: 2024, view: "change", flow: "in" });
  assert.equal(read("?year=2005").year, 2024);
  assert.equal(read("?year=abc").year, 2024);
  assert.equal(read("?view=map").view, "change");
  assert.equal(read("?flow=sideways").flow, "in");
  assert.deepEqual(read(""), { fips: null, year: 2024, view: "change", flow: "in" });
});

test("state treats malformed counties and years as bad", () => {
  for (const q of ["?county=4845", "?county=abcde", "?county=%3Cscript%3E", "?county=484531"]) {
    assert.equal(read(q).fips, null, q);
    assert.equal(state.badCounty(loc(q), counties), true, q);
  }
  for (const q of ["?year=2030", "?year=2019.5", "?year=", "?year=2011", "?year=02019"]) {
    assert.equal(read(q).year, 2024, q);
  }
  assert.equal(read("?view=OUTSIDE").view, "change");
  assert.equal(read("?flow=OUT").flow, "in");
});

test("badCounty is true only when a link names a county we do not have", () => {
  assert.equal(state.badCounty(loc("?county=99999&year=abc"), counties), true);
  assert.equal(state.badCounty(loc("?county=48453"), counties), false);
  assert.equal(state.badCounty(loc("?county="), counties), false);
  assert.equal(state.badCounty(loc("?year=2019"), counties), false);
});

test("a county with no figures for the year still opens", () => {
  assert.equal(read("?county=02020&year=2024").fips, "02020");
});

test("write omits defaults", () => {
  assert.equal(state.write({ fips: null, year: 2024, view: "change", flow: "in" }, meta), "");
  assert.equal(state.write({ fips: "48453", year: 2024, view: "change", flow: "in" }, meta), "?county=48453");
  assert.equal(
    state.write({ fips: "48453", year: 2019, view: "outside", flow: "out" }, meta),
    "?county=48453&year=2019&view=outside&flow=out",
  );
  assert.equal(state.write({ fips: null, year: 2019, view: "change", flow: "in" }, meta), "?year=2019");
  assert.equal(state.write({ fips: null, year: 2024, view: "outside", flow: "in" }, meta), "?view=outside");
  // Flow lines show only with a county, so no county means no flow.
  assert.equal(state.write({ fips: null, year: 2024, view: "change", flow: "out" }, meta), "");
});

test("write without meta keeps the year, for citations", () => {
  assert.equal(state.write({ fips: "48453", year: 2024, view: "change", flow: "in" }), "?county=48453&year=2024");
  assert.equal(state.write({ fips: null, year: 2024 }), "?year=2024");
});

test("read after write returns the same state", () => {
  for (const s of [
    { fips: null, year: 2024, view: "change", flow: "in" },
    { fips: "48453", year: 2010, view: "outside", flow: "out" },
    { fips: "02020", year: 2024, view: "change", flow: "out" },
  ]) {
    assert.deepEqual(read(state.write(s, meta)), s);
  }
});

test("canonical rewrites bad and default parts out of a link", () => {
  assert.equal(state.canonical(loc("?county=99999&year=abc"), meta, counties), "");
  assert.equal(state.canonical(loc("?county=48453&year=2024&view=change&flow=in"), meta, counties), "?county=48453");
  assert.equal(state.canonical(loc("?flow=out&view=outside&year=2019&county=48453"), meta, counties), "?county=48453&year=2019&view=outside&flow=out");
});

test("the citation link comes from state.write", () => {
  const view = { fips: "48453", year: 2019, view: "outside", flow: "out" };
  assert.ok(cite.line({ ...view, name: "Travis County, TX" }).endsWith(`daytime-magnet/${state.write(view)}`));
  assert.equal("query" in cite, false, "state.js owns the query string");
});

test("urlFor keeps the path and the hash for push and replace alike", () => {
  assert.equal(state.urlFor({ pathname: "/daytime-magnet/", hash: "#main" }, "?county=48453"), "/daytime-magnet/?county=48453#main");
  assert.equal(state.urlFor({ pathname: "/daytime-magnet/", hash: "" }, ""), "/daytime-magnet/");
  assert.equal("lastYearLink" in state, false, "detail.js gives the year; no headline regex");
});

test("state reads real keys from counties.json", () => {
  const realMeta = JSON.parse(readFileSync(new URL("../data/meta.json", import.meta.url), "utf8"));
  const realCounties = JSON.parse(readFileSync(new URL("../data/counties.json", import.meta.url), "utf8"));
  const latest = realMeta.years[realMeta.years.length - 1];
  assert.deepEqual(state.read(loc("?county=48453&year=2019&view=outside&flow=out"), realMeta, realCounties), {
    fips: "48453",
    year: 2019,
    view: "outside",
    flow: "out",
  });
  assert.deepEqual(state.read(loc("?county=99999&year=abc"), realMeta, realCounties), {
    fips: null,
    year: latest,
    view: "change",
    flow: "in",
  });
  assert.equal(state.read(loc("?county=02020&year=2024"), realMeta, realCounties).fips, "02020");
});
