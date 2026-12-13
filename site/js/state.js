// URL state. The page address names the county, the year, the map view and
// the flow direction: ?county=<FIPS>&year=<Y>&view=change|outside&flow=in|out.
// A part at its default is left out: no county is the arrival view, the
// default year is the latest in meta.years, the default view is change and
// the default flow is in. Flow is written only with a county, since flow
// lines show only then. The bare page has no query string.
//
// A county we do not have, or a year outside meta.years, falls back to the
// default. This module is the one owner of the query string; cite.js builds
// the citation link from write().
//
// Pure functions. `location` is anything with a `search` string.

const COUNTY = /^\d{5}$/;
const YEAR = /^\d{4}$/;

function rowsOf(counties) {
  return (counties && counties.counties) || counties || {};
}

function latest(meta) {
  const ys = meta.years;
  return ys[ys.length - 1];
}

// read(location, meta, counties) -> {fips|null, year, view, flow}
// counties is counties.json ({years, counties}) or its counties map.
export function read(location, meta, counties) {
  const params = new URLSearchParams(location.search || "");
  const asked = params.get("county");
  const fips = asked && COUNTY.test(asked) && Object.hasOwn(rowsOf(counties), asked) ? asked : null;

  const yearText = params.get("year");
  const yearNum = yearText !== null && YEAR.test(yearText) ? Number(yearText) : NaN;
  const year = meta.years.includes(yearNum) ? yearNum : latest(meta);

  const view = params.get("view") === "outside" ? "outside" : "change";
  const flow = params.get("flow") === "out" ? "out" : "in";
  return { fips, year, view, flow };
}

// True when the link names a county we cannot open. An empty county= is no
// county, not a bad one.
export function badCounty(location, counties) {
  const asked = new URLSearchParams(location.search || "").get("county");
  if (!asked) return false;
  return !(COUNTY.test(asked) && Object.hasOwn(rowsOf(counties), asked));
}

// write({fips, year, view, flow}, meta) -> "?county=...&year=..." or "".
// With meta, the latest year is left out. Without meta the year is always
// kept, so a citation keeps naming the same year after new data.
export function write({ fips, year, view, flow }, meta) {
  const p = [];
  if (fips) p.push(`county=${fips}`);
  if (year != null && !(meta && year === latest(meta))) p.push(`year=${year}`);
  if (view === "outside") p.push("view=outside");
  if (fips && flow === "out") p.push("flow=out");
  return p.length ? `?${p.join("&")}` : "";
}

// The canonical query for any link.
export function canonical(location, meta, counties) {
  return write(read(location, meta, counties), meta);
}

// The full address for a query: the path, the query and any hash. Used for
// both pushState and replaceState, so a new entry and a replaced one keep the
// hash the same way. `location` is anything with pathname and hash.
export function urlFor(location, query) {
  return `${location.pathname}${query}${location.hash || ""}`;
}
