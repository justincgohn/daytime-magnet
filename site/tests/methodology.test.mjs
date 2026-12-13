// The methodology page states live figures. Each one is marked with a data
// attribute naming where it comes from, and this test recomputes it from
// site/data. A rebuild that changes a figure fails here until the page is
// updated. The worked sentences and citations are checked against the same
// rule and cite functions the main page uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as format from "../js/format.js";
import * as cite from "../js/cite.js";
import * as rules from "../js/rules.js";
import { derive } from "../js/measure.js";
import { national } from "../js/measure.js";
import { ledeFor } from "../js/landing.js";
import { summary, historyText } from "../js/detail.js";
import { labelFor } from "../js/search.js";
import { REMOTE } from "../js/charts/history.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const html = read("../methodology.html");
const meta = JSON.parse(read("../data/meta.json"));
const core = JSON.parse(read("../data/counties.json"));
const rows = core.counties;

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const text = (s) =>
  s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const marks = (attr) =>
  [...html.matchAll(new RegExp(`<span ${attr}="([^"]+)">([^<]*)</span>`, "g"))].map((m) => ({ spec: m[1], shown: m[2] }));

function at(fips, year) {
  const c = rows[fips];
  const k = meta.years.indexOf(year);
  const [j, r, i, pop] = [c.j[k], c.r[k], c.i[k], c.pop[k]];
  return { j, r, i, pop, ...derive(j, r, i, pop, meta.classes) };
}

function metaValue(path) {
  if (path === "generated") return format.longDate(meta.generated);
  if (path === "years.first") return String(meta.years[0]);
  if (path === "years.last") return String(meta.years.at(-1));
  let v = meta;
  for (const k of path.split(".")) v = v[k];
  return String(v);
}

function countyValue(spec) {
  const [fips, field, yearText] = spec.split(" ");
  const f = at(fips, Number(yearText));
  switch (field) {
    case "j":
    case "r":
    case "i":
    case "pop":
    case "cin":
    case "cout":
      return WHOLE.format(f[field]);
    case "change": return format.count(f.change);
    case "per100": return format.signedPer100(f.per100);
    case "outside": return f.outside_share.toFixed(1);
    case "jobs": return f.jobs_per_res.toFixed(2);
    default: throw new Error(`unknown field ${field}`);
  }
}

function nationalValue(spec) {
  const [yearText, field] = spec.split(" ");
  const n = national(core, meta.years.indexOf(Number(yearText)));
  switch (field) {
    case "outside": return WHOLE.format(n.outside);
    case "total": return WHOLE.format(n.total);
    case "share": return n.share.toFixed(1);
    default: throw new Error(`unknown field ${field}`);
  }
}

function shareValue(spec) {
  const [view, yearText, k] = spec.split(" ");
  const year = Number(yearText);
  const key = view === "change" ? "cls" : "outside_cls";
  const counts = [0, 0, 0, 0, 0];
  let total = 0;
  for (const fips of Object.keys(rows)) {
    const c = at(fips, year)[key];
    if (c === null || c === undefined) continue;
    total += 1;
    counts[c] += 1;
  }
  return ((counts[Number(k)] / total) * 100).toFixed(1);
}

function countValue(spec) {
  const [what, yearText] = spec.split(" ");
  if (what === "counties") return WHOLE.format(Object.keys(rows).length);
  if (what === "flagged") return WHOLE.format(Object.values(rows).filter((c) => c.ms_share >= 0.02).length);
  if (what === "gap-flagged") return WHOLE.format(Object.values(rows).filter((c) => c.gap_share && c.gap_share["25"] >= 0.02).length);
  if (what === "with-data") {
    const year = Number(yearText);
    return WHOLE.format(Object.keys(rows).filter((f) => Number.isFinite(at(f, year).per100)).length);
  }
  throw new Error(`unknown count ${what}`);
}

function flagValue(fips) {
  return format.pct(rows[fips].ms_share * 100);
}

// Commuters a missing state cuts off, from counties.json: the share times
// the county's commute out in the year the share comes from (2021 for
// ms_share, the last year before Michigan's gap; 2011 for gap_share).
function affected(fips, kind) {
  const share = kind === "gap" ? rows[fips].gap_share["25"] : rows[fips].ms_share;
  return share * at(fips, kind === "gap" ? 2011 : 2021).cout;
}

function affectedValue(spec) {
  const [fips, kind] = spec.split(" ");
  return format.people(affected(fips, kind));
}

// The top county among the flagged ones, by commuters or by share.
function topBy(kind, measure) {
  const keyed = Object.keys(rows).filter((f) => (kind === "gap" ? rows[f].gap_share && rows[f].gap_share["25"] >= 0.02 : rows[f].ms_share >= 0.02));
  const value = (f) => (measure === "count" ? affected(f, kind) : kind === "gap" ? rows[f].gap_share["25"] : rows[f].ms_share);
  return keyed.reduce((a, b) => (value(b) > value(a) ? b : a));
}

function gapValue(fips) {
  return format.pct(rows[fips].gap_share["25"] * 100);
}

test("the page marks live figures", () => {
  for (const attr of ["data-meta", "data-county", "data-national", "data-share", "data-count", "data-flag", "data-gap", "data-affected", "data-top"]) {
    assert.ok(marks(attr).length > 0, `no ${attr} marks`);
  }
});

test("every data-meta figure matches meta.json", () => {
  for (const { spec, shown } of marks("data-meta")) assert.equal(shown, metaValue(spec), spec);
});

test("every data-county figure matches counties.json", () => {
  for (const { spec, shown } of marks("data-county")) assert.equal(shown, countyValue(spec), spec);
});

test("every data-national figure matches the national sums", () => {
  for (const { spec, shown } of marks("data-national")) assert.equal(shown, nationalValue(spec), spec);
});

test("every class share matches the data", () => {
  for (const { spec, shown } of marks("data-share")) assert.equal(shown, shareValue(spec), spec);
});

test("every county count matches counties.json", () => {
  for (const { spec, shown } of marks("data-count")) assert.equal(shown, countValue(spec), spec);
});

test("every flag share matches ms_share", () => {
  for (const { spec, shown } of marks("data-flag")) assert.equal(shown, flagValue(spec), spec);
});

test("every affected count matches the share times commute out", () => {
  for (const { spec, shown } of marks("data-affected")) assert.equal(shown, affectedValue(spec), spec);
});

test("every county called the top one is the top one", () => {
  // data-top="<fips> <ms|gap> <count|share>" wraps the claim.
  const tops = marks("data-top");
  assert.ok(tops.length >= 4, "the page marks the top counties by count and by share");
  for (const { spec } of tops) {
    const [fips, kind, measure] = spec.split(" ");
    assert.equal(topBy(kind, measure), fips, spec);
  }
  const specs = tops.map((t) => t.spec);
  for (const want of ["39095 ms count", "55037 ms share", "44007 gap count", "44007 gap share"]) assert.ok(specs.includes(want), want);
});

test("the page says largest only with its measure", () => {
  const page = text(html);
  assert.ok(!/largest case/.test(page), "largest case names no measure");
});

test("every gap share matches gap_share", () => {
  for (const { spec, shown } of marks("data-gap")) assert.equal(shown, gapValue(spec), spec);
});

test("the class tables cover every class in both views", () => {
  for (const view of ["change", "outside"]) {
    for (let k = 0; k < 5; k += 1) {
      assert.ok(marks("data-share").some(({ spec }) => spec === `${view} ${meta.years.at(-1)} ${k}`), `${view} class ${k}`);
    }
  }
});

test("the citation examples match cite.line", () => {
  const page = text(html);
  const views = [
    { fips: "48453", year: 2024, view: "change", flow: "in" },
    { fips: "24017", year: 2024, view: "outside", flow: "out" },
    { fips: null, year: 2024, view: "change", flow: "in" },
  ];
  for (const v of views) {
    const name = v.fips ? labelFor(rows[v.fips]) : "United States";
    const expected = cite.line({ ...v, name });
    assert.ok(page.includes(expected), expected);
  }
});

test("the worked sentences match the rules", () => {
  const page = text(html);
  const has = (s) => assert.ok(s && page.includes(s), s);

  has(ledeFor(core, meta, 2024));

  const travis = summary({ counties: core, meta, fips: "48453", year: 2024 });
  has(travis.headline);
  has(travis.rank);
  has(summary({ counties: core, meta, fips: "24017", year: 2024 }).headline);
  has(summary({ counties: core, meta, fips: "39095", year: 2024 }).headline);

  const lucas = summary({ counties: core, meta, fips: "39095", year: 2023 });
  assert.equal(lucas.notes.length, 1);
  has(lucas.notes[0]);
  has(historyText({ county: rows["39095"], meta, name: labelFor(rows["39095"]) }).title);

  has(summary({ counties: core, meta, fips: "02020", year: 2024 }).headline);
  // Ruling 15: Massachusetts 2010.
  has(ledeFor(core, meta, 2010).match(/Excludes .*$/)[0]);
  has(summary({ counties: core, meta, fips: "25017", year: 2010 }).headline);
  const providence = summary({ counties: core, meta, fips: "44007", year: 2010 });
  assert.equal(providence.notes.length, 1);
  has(providence.notes[0]);
  has(rules.smallNote({ name: labelFor(rows["48301"]), pop: at("48301", 2024).pop, per100: at("48301", 2024).per100 }));
  has(REMOTE.label);
});

test("the ACS comparison names its table and year", () => {
  const page = text(html);
  assert.match(page, /B08007/);
  assert.match(page, /2024 American Community Survey 1-year/);
});

test("the page carries the byline", () => {
  assert.ok(html.includes("By <a href=\"https://justingohn.com\">Justin C Gohn CRE MAI</a>"));
});

test("the page uses no em dashes and loads nothing from another host", () => {
  assert.ok(!html.includes("—"));
  assert.doesNotMatch(html, /<(script|link|img|iframe)\b[^>]*(src|href)="(https?:)?\/\//);
});
