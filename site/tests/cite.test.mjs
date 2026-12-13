import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as cite from "../js/cite.js";

const META = JSON.parse(readFileSync(new URL("../data/meta.json", import.meta.url), "utf8"));

const FIXED = {
  data_through: { lodes: 2024, popest: 2023 },
  sources: {
    lodes: { publisher: "U.S. Census Bureau", series: "LODES" },
    popest: { publisher: "U.S. Census Bureau", series: "Population Estimates" },
    other: { publisher: "Someone Else", series: "Other Series" },
  },
};

test("sourceLine names one publisher once and the latest data year", () => {
  assert.equal(
    cite.sourceLine(FIXED, ["lodes", "popest"]),
    "Source: U.S. Census Bureau, LODES; Population Estimates. Data through 2024.",
  );
  assert.equal(cite.sourceLine(FIXED, ["popest"]), "Source: U.S. Census Bureau, Population Estimates. Data through 2023.");
  assert.equal(
    cite.sourceLine(FIXED, ["lodes", "other", "nope"]),
    "Source: U.S. Census Bureau, LODES; Someone Else, Other Series. Data through 2024.",
  );
  assert.equal(cite.sourceLine(FIXED, ["nope"]), "");
});

test("sourceLine works on the real meta.json", () => {
  const s = cite.sourceLine(META, ["lodes", "popest"]);
  assert.match(s, /^Source: U\.S\. Census Bureau, LEHD Origin-Destination/);
  assert.match(s, /\. Data through \d{4}\.$/);
  assert.doesNotMatch(s, /undefined|null|NaN/);
});

test("line cites a county and the nation", () => {
  assert.equal(
    cite.line({ fips: "48453", name: "Travis County, TX", year: 2024, view: "change" }),
    "Daytime Magnet: Travis County, TX, 2024. By Justin C Gohn CRE MAI. https://justincgohn.github.io/daytime-magnet/?county=48453&year=2024",
  );
  assert.equal(
    cite.line({ fips: "48453", name: "Travis County, TX", year: 2020, view: "outside", flow: "out" }),
    "Daytime Magnet: Travis County, TX, 2020, share of working residents who work outside the county. By Justin C Gohn CRE MAI. https://justincgohn.github.io/daytime-magnet/?county=48453&year=2020&view=outside&flow=out",
  );
  assert.equal(
    cite.line({ name: "United States", year: 2024, view: "change" }),
    "Daytime Magnet: United States, 2024. By Justin C Gohn CRE MAI. https://justincgohn.github.io/daytime-magnet/?year=2024",
  );
});

test("the byline never names the firm", () => {
  assert.equal(cite.BYLINE, "Justin C Gohn CRE MAI");
  assert.equal(cite.BYLINE_URL, "https://justingohn.com");
});
