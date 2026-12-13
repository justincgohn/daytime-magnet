// The county detail: what commuting does to one county's population on a
// workday, for the selected year. Built in spec 6.4 order: headline and rank
// sentence, key figures, commuting over time, where its workers live and
// where its residents work, where it ranks, then the notes.
//
// render(el, fips, ctx) draws it. Called again with the same county when the
// year changes, it updates the text and redraws the charts in place.
// Nothing here keeps the selection or writes URLs. County links call
// ctx.onSelect(fips), the back button calls ctx.onClear(). ctx.onFlows, when
// given, gets the in and out lists for the year, for the map.
//
// Pure helpers (flowRows, summary, figureItems, lastYearWith, michiganBreak,
// historyText) are tested in
// tests/detail.test.mjs. render() needs a DOM and the d3 global.

import * as format from "./format.js";
import * as rules from "./rules.js";
import * as cite from "./cite.js";
import * as data from "./data.js";
import { derive, rank, isSmall, CLASS_LABELS, stateName } from "./measure.js";
import { labelFor } from "./search.js";
import { flowList } from "./flows.js";
import { h } from "./landing.js";
import * as history from "./charts/history.js";
import * as strip from "./charts/rank.js";

const SOURCES = ["lodes", "popest"];
const NA = "Not available";
// Flows under this many workers fold into "All other counties".
const FLOW_MIN = 10;
// Rows shown in each flow table.
const FLOW_SHOW = 10;

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const TWO_DECIMALS = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const rowsOf = (core) => (core && core.counties ? core.counties : {});

// ---------- Pure helpers ----------

/**
 * The rows of one flow table. list: [[fips, workers], ...], largest first.
 * total: everyone who commutes that way (commute in or commute out).
 * Partners under `min` workers are dropped, and at most `show` are kept.
 * Returns {rows: [[fips, workers, share]], other}: share is a percent of
 * total, other is total minus the workers shown. Both are null without a
 * total.
 */
export function flowRows(list, total, min = FLOW_MIN, show = FLOW_SHOW) {
  const hasTotal = isNum(total) && total > 0;
  const kept = (Array.isArray(list) ? list : [])
    .filter(([, w]) => isNum(w) && w >= min)
    .slice(0, show)
    .map(([fips, w]) => [fips, w, hasTotal ? (w / total) * 100 : null]);
  const shown = kept.reduce((s, r) => s + r[1], 0);
  return { rows: kept, other: hasTotal ? Math.max(0, total - shown) : isNum(total) ? 0 : null };
}

// The figures for one county row at year index k. All null when missing.
function figuresAt(county, k, classes) {
  const at = (a) => (county && Array.isArray(a) && k >= 0 ? a[k] ?? null : null);
  const pop = at(county && county.pop);
  const j = at(county && county.j);
  const r = at(county && county.r);
  const i = at(county && county.i);
  return { j, r, i, pop, ...derive(j, r, i, pop, classes) };
}

const hasFigures = (f) => isNum(f.change) && isNum(f.per100);

// The latest year with figures, or null.
export function lastYearWith(county, years) {
  for (let k = years.length - 1; k >= 0; k -= 1) {
    if (hasFigures(figuresAt(county, k))) return years[k];
  }
  return null;
}

// A county with this share of its outside workers in the states whose files
// stop for good (ms_share) is flagged: its figures drop when Michigan's files
// go missing (decision 0002). The same share in a state with a closed gap
// (gap_share, Massachusetts 2010) flags it in the gap years only.
const FLAG_SHARE = 0.02;
// Ruling 13: the history break is Michigan's alone.
const MICHIGAN = "26";

const isFlagged = (county) => Boolean(county) && isNum(county.ms_share) && county.ms_share >= FLAG_SHARE;

/**
 * Michigan's first missing year for a flagged county, or null. From that
 * year on, commuting to and from Michigan is left out of its figures.
 */
export function michiganBreak(county, meta) {
  if (!isFlagged(county)) return null;
  const years = (meta && meta.missing && meta.missing[MICHIGAN]) || [];
  return years.length ? Math.min(...years) : null;
}

/**
 * The words around the history chart, DOM-free.
 * Returns {rows, first, last, title, dek, aria, breaks}. first and last are
 * the rows the title compares: for a flagged county, last is the last year
 * before Michigan went missing. aria leaves out the selected year, which
 * drawHistory adds. first and last are null when no year has figures.
 */
export function historyText({ county, meta, name }) {
  const years = (meta && meta.years) || [];
  const rows = history.historyRows(county, years);
  const shown = rows.filter((r) => isNum(r.change));
  const brk = michiganBreak(county, meta);
  const before = isNum(brk) ? shown.filter((r) => r.year < brk) : shown;
  const first = shown[0] || null;
  const last = (before.length ? before[before.length - 1] : shown[shown.length - 1]) || null;
  const step = isNum(brk) ? ` Commuting to and from Michigan is left out from ${brk} on, so the lines step down there.` : "";
  const title = first ? rules.historyTitle({ name, first, last }) : "";
  const dek = `Commute in, commute out, and the workday change (commute in minus commute out), each year from ${years[0]} to ${years[years.length - 1]}. The selected year is marked. Gaps are years with no figures.${step}`;
  const end = shown[shown.length - 1];
  const aria = first ? `Line chart of commute in, commute out and workday change for ${name}, ${first.year} to ${end.year}.${step}` : "";
  const breaks = isNum(brk) && years.includes(brk) ? [{ year: brk, label: "Michigan data missing from here on" }] : [];
  return { rows, first, last, title, dek, aria, breaks };
}

/**
 * The key figures as {label, value, note}, in spec order, DOM-free.
 * None when the county has no figures for the year.
 */
export function figureItems(county, k, classes) {
  const f = figuresAt(county, k, classes);
  if (!hasFigures(f)) return [];
  return [
    { label: "Jobs in the county", value: WHOLE.format(f.j), note: "Primary jobs held there" },
    { label: "Working residents", value: WHOLE.format(f.r), note: "Residents with a primary job" },
    { label: "Commute in", value: WHOLE.format(f.cin), note: "Work here, live in another county" },
    { label: "Commute out", value: WHOLE.format(f.cout), note: "Live here, work in another county" },
    { label: "Workday change", value: format.count(f.change), note: "Commute in minus commute out" },
    { label: "Per 100 residents", value: format.signedPer100(f.per100), note: isNum(f.cls) ? CLASS_LABELS[f.cls] : "" },
    { label: "Jobs per working resident", value: isNum(f.jobs_per_res) ? TWO_DECIMALS.format(f.jobs_per_res) : NA, note: "Jobs in the county over working residents" },
  ];
}

// Per 100 residents for every county with figures in a year, cached.
const rankCache = new WeakMap();
function rankValuesFor(core, year) {
  if (!rankCache.has(core)) rankCache.set(core, new Map());
  const byYear = rankCache.get(core);
  if (!byYear.has(year)) byYear.set(year, strip.rankValues(core, year));
  return byYear.get(year);
}

// The missing-state notes for a county in `year`, from meta.missing.
function missingStateNotes(core, meta, county, name, year) {
  const missing = (meta && meta.missing) || {};
  const years = (meta && meta.years) || [];
  const lastYear = years[years.length - 1];
  const notes = [];
  // States whose files stop for good: missing in the last year. ms_share is
  // their combined share. Latest gap first: "Michigan or Alaska".
  const ended = Object.entries(missing)
    .filter(([, ys]) => ys.includes(lastYear))
    .sort(([, a], [, b]) => Math.min(...b) - Math.min(...a))
    .map(([code]) => code);
  // That note shows only in Michigan's missing years, and only for a flagged
  // county. Alaska alone (2017 to 2021) never triggers it, and it names
  // Michigan only: the flag is about Michigan's break.
  if (isFlagged(county) && (missing[MICHIGAN] || []).includes(year)) {
    const note = rules.missingStateNote({
      name, year, share: county.ms_share,
      states: [stateName(rowsOf(core), MICHIGAN)],
      shareStates: ended.map((code) => stateName(rowsOf(core), code)),
    });
    if (note) notes.push(note);
  }
  // A closed gap (Massachusetts 2010): the share in the first year after it.
  for (const [code, share] of Object.entries(county.gap_share || {})) {
    const ys = missing[code] || [];
    if (!ys.includes(year) || !isNum(share) || share < FLAG_SHARE) continue;
    const after = Math.max(...ys) + 1;
    const note = rules.missingStateNote({
      name, year, share, states: [stateName(rowsOf(core), code)], when: `In ${after}, the first year after the gap`,
    });
    if (note) notes.push(note);
  }
  return notes;
}

/**
 * The text of the detail for one county and year, DOM-free.
 * Returns {available, name, headline, yearLink, rank, notes, figures}.
 * figures holds the derived values when available. yearLink is
 * {before, year, after} when the county has no figures for the year and
 * another year has them: the headline split around that year.
 */
export function summary({ counties, meta, fips, year }) {
  const core = counties;
  const county = rowsOf(core)[fips];
  const years = (meta && meta.years) || core.years || [];
  const name = labelFor(county);
  const k = years.indexOf(year);
  const f = figuresAt(county, k, meta && meta.classes);
  if (!county || !hasFigures(f)) {
    const last = county ? years.filter((y) => y < year).reverse().find((y) => hasFigures(figuresAt(county, years.indexOf(y)))) : null;
    const first = county && !isNum(last) ? years.find((y) => y > year && hasFigures(figuresAt(county, years.indexOf(y)))) : null;
    const parts = rules.notAvailableParts({ name, year, last: last ?? null, first: first ?? null });
    const headline = rules.notAvailable({ name, year, last: last ?? null, first: first ?? null });
    const yearLink = parts.year === null ? null : parts;
    return { available: false, name, headline, yearLink, rank: "", notes: [], figures: f };
  }
  const headline = rules.countyHeadline({ name, year, change: f.change, per100: f.per100, cls: f.cls });
  const r = rank(fips, rankValuesFor(core, year));
  const notes = [];
  if (isSmall(f.pop)) notes.push(rules.smallNote({ name, pop: f.pop, per100: f.per100 }));
  notes.push(...missingStateNotes(core, meta, county, name, year));
  return { available: true, name, headline, yearLink: null, rank: r ? rules.rankSentence(r) : "", notes, figures: f, r };
}

// ---------- DOM ----------

function figure(label, value, note) {
  return h(
    "div",
    { class: "figure" },
    h("dt", { text: label }),
    h("dd", {}, h("div", { class: "figure-value num", text: value }), h("div", { class: "figure-note", text: note })),
  );
}

function swatch(cls, text) {
  return h("li", {}, h("span", { class: `key-swatch ${cls}`, "aria-hidden": "true" }), text);
}

function exhibit(id, cls) {
  const title = h("h3", { class: "exhibit-title", id: `${id}-title` });
  const dek = h("p", { class: "dek" });
  const legend = h("ul", { class: "chart-key", "aria-hidden": "true" });
  const chart = h("div", { class: `chart-box ${cls}` });
  const status = h("p", { class: "state-note" });
  status.hidden = true;
  const source = h("p", { class: "source-line" });
  const section = h("section", { class: "detail-exhibit", "aria-labelledby": `${id}-title` }, title, dek, legend, chart, status, source);
  return { section, title, dek, legend, chart, status, source };
}

const DIRECTIONS = {
  in: { id: "detail-flow-in", heading: "Where its workers live" },
  out: { id: "detail-flow-out", heading: "Where its residents work" },
};

// ---------- Build once per county ----------

function build(el, fips, ctx) {
  const { meta, counties } = ctx;
  const county = rowsOf(counties)[fips];
  const back = h("button", { type: "button", class: "button detail-back", text: "Back to the United States" });
  back.addEventListener("click", () => ctx.onClear && ctx.onClear());
  const heading = h("h2", { class: "detail-name", id: "detail-title", tabindex: "-1", text: labelFor(county) });
  const head = h("div", { class: "detail-head" }, h("div", {}, h("p", { class: "detail-kicker", text: "County" }), heading), back);

  const text = h("div", { class: "detail-text" });
  const figs = h("dl", { class: "figures detail-figures" });
  const figSource = h("p", { class: "source-line detail-figures-source", text: cite.sourceLine(meta, SOURCES) });

  const historyX = exhibit("detail-history", "history-box");
  historyX.legend.append(swatch("line-cin", "Commute in"), swatch("line-cout", "Commute out"), swatch("line-change", "Workday change"));
  historyX.source.textContent = cite.sourceLine(meta, SOURCES);

  const flowX = {};
  for (const dir of ["in", "out"]) {
    const x = exhibit(DIRECTIONS[dir].id, "flow-box");
    x.chart.className = "table-scroll flow-host";
    x.source.textContent = cite.sourceLine(meta, ["lodes"]);
    x.chart.addEventListener("click", (event) => {
      const b = event.target.closest(".table-place");
      if (b && ctx.onSelect) ctx.onSelect(b.dataset.key);
    });
    flowX[dir] = x;
  }
  const flows = h("div", { class: "detail-flows" }, flowX.in.section, flowX.out.section);

  const rankX = exhibit("detail-rank", "rank-box");
  rankX.source.textContent = cite.sourceLine(meta, SOURCES);

  const notes = h("div", { class: "detail-notes" });

  el.replaceChildren(head, text, figs, figSource, historyX.section, flows, rankX.section, notes);
  el.setAttribute("aria-labelledby", "detail-title");
  el.classList.add("detail");

  const state = { fips, county, heading, text, figs, figSource, historyX, flowX, flows, rankX, notes, flowDoc: null, flowError: false };
  el.__detail = state;

  data.loadFlows(fips).then(
    (doc) => {
      if (el.__detail !== state) return;
      state.flowDoc = doc;
      drawFlows(state, state.ctx);
    },
    () => {
      if (el.__detail !== state) return;
      state.flowError = true;
      drawFlows(state, state.ctx);
    },
  );
  return state;
}

// ---------- Update for a year ----------

function drawHistory(state, ctx, s, animate) {
  const { historyX, county } = state;
  const t = historyText({ county, meta: ctx.meta, name: s.name });
  historyX.section.hidden = !t.first;
  if (!t.first) return;
  historyX.title.textContent = t.title;
  historyX.dek.textContent = t.dek;
  const sel = t.rows.find((r) => r.year === ctx.year);
  const at = sel && isNum(sel.change)
    ? ` In ${ctx.year}, commute in was ${WHOLE.format(sel.cin)}, commute out was ${WHOLE.format(sel.cout)}, and the workday change was ${format.count(sel.change)}.`
    : ` Figures are not available for ${ctx.year}.`;
  history.draw(historyX.chart, { rows: t.rows, year: ctx.year, label: `${t.aria}${at}`, breaks: t.breaks }, { animate });
}

function shareText(share) {
  if (!isNum(share)) return NA;
  return share > 0 && share < 0.5 ? "Under 1%" : format.pct(share);
}

function flowTitle(dir, name, top, share) {
  const pct = shareText(share).replace("Under 1%", "under 1%");
  return dir === "in"
    ? `${pct} of the people who commute into ${name} live in ${top}, more than in any other county.`
    : `${pct} of ${name} residents who work in another county work in ${top}, more than in any other.`;
}

function drawFlows(state, ctx) {
  if (!ctx) return;
  const { flowX, county, flowDoc, flowError } = state;
  const s = state.summary;
  const counties = rowsOf(ctx.counties);
  const sent = {};
  for (const dir of ["in", "out"]) {
    const x = flowX[dir];
    x.section.hidden = !s.available;
    if (!s.available) continue;
    const total = dir === "in" ? s.figures.cin : s.figures.cout;
    const list = flowDoc ? flowList(flowDoc, dir, ctx.year) : null;
    x.chart.replaceChildren();
    x.status.hidden = true;
    if (!flowDoc) {
      x.title.textContent = DIRECTIONS[dir].heading;
      x.status.hidden = false;
      x.status.textContent = flowError ? "The commuter flows did not load. Reload the page to try again." : "Loading the commuter flows.";
      continue;
    }
    const { rows, other } = flowRows(list, total);
    sent[dir] = rows.map(([f, w]) => [f, w]);
    if (!rows.length) {
      x.title.textContent = DIRECTIONS[dir].heading;
      x.status.hidden = false;
      x.status.textContent = list
        ? `No other county sent or took ${FLOW_MIN} or more of these commuters in ${ctx.year}.`
        : `Commuter flows for ${s.name} are not available for ${ctx.year}.`;
      continue;
    }
    const nameOf = (f) => (counties[f] ? labelFor(counties[f]) : f);
    x.title.textContent = flowTitle(dir, s.name, nameOf(rows[0][0]), rows[0][2]);
    x.dek.textContent = dir === "in"
      ? `${DIRECTIONS.in.heading}: the ${rows.length} counties that send the most commuters into ${s.name}, ${ctx.year}. Share is of all ${WHOLE.format(total)} who commute in.`
      : `${DIRECTIONS.out.heading}: the ${rows.length} counties that take the most commuters from ${s.name}, ${ctx.year}. Share is of all ${WHOLE.format(total)} who commute out.`;
    const head = h(
      "tr",
      {},
      h("th", { scope: "col", text: "County" }),
      h("th", { scope: "col", class: "num", text: "Workers" }),
      h("th", { scope: "col", class: "num", text: "Share" }),
    );
    const body = rows.map(([f, w, share]) =>
      h(
        "tr",
        {},
        h("th", { scope: "row" }, counties[f] ? h("button", { type: "button", class: "table-place", "data-key": f, text: nameOf(f) }) : nameOf(f)),
        h("td", { class: "num", text: WHOLE.format(w) }),
        h("td", { class: "num", text: shareText(share) }),
      ),
    );
    if (isNum(other)) {
      body.push(
        h(
          "tr",
          { class: "flow-other" },
          h("th", { scope: "row", text: "All other counties" }),
          h("td", { class: "num", text: WHOLE.format(other) }),
          h("td", { class: "num", text: shareText(total > 0 ? (other / total) * 100 : null) }),
        ),
      );
    }
    const table = h(
      "table",
      { class: "data-table flow-table" },
      h("caption", { class: "visually-hidden", text: `${DIRECTIONS[dir].heading}, ${s.name}, ${ctx.year}. Largest first, then all other counties.` }),
      h("thead", {}, head),
      h("tbody", {}, ...body),
    );
    x.chart.replaceChildren(table);
  }
  state.flows.hidden = !s.available;
  if (ctx.onFlows) ctx.onFlows({ in: sent.in || [], out: sent.out || [] });
}

function drawRank(state, ctx, s, animate) {
  const { rankX, fips } = state;
  const values = rankValuesFor(ctx.counties, ctx.year);
  const r = s.available ? s.r : null;
  rankX.section.hidden = !r || r.of < 2;
  if (rankX.section.hidden) return;
  rankX.title.textContent = `${s.name} ranks ${format.ordinal(r.rank)} of ${WHOLE.format(r.of)} counties by workday change per 100 residents.`;
  rankX.dek.textContent = `Each dot is one of the ${WHOLE.format(r.of)} counties with figures for ${ctx.year}, placed by workday change per 100 residents. Counties that lose people are to the left of zero, counties that gain are to the right.`;
  const label = `Strip chart of workday change per 100 residents for ${WHOLE.format(r.of)} counties in ${ctx.year}. ${s.name} is at ${format.signedPer100(values.get(fips))}, ${format.ordinal(r.rank)} from the top.`;
  strip.draw(rankX.chart, { values, key: fips, name: labelFor(state.county), label }, { animate });
}

function update(el, state, ctx, { animate = true } = {}) {
  state.ctx = ctx;
  const s = summary({ counties: ctx.counties, meta: ctx.meta, fips: state.fips, year: ctx.year });
  state.summary = s;
  const headline = h("p", { class: "detail-headline", text: s.headline });
  if (s.yearLink && ctx.onYear) {
    const y = s.yearLink.year;
    const button = h("button", { type: "button", class: "table-place year-link", "aria-label": `Show ${y}`, text: String(y) });
    button.addEventListener("click", () => ctx.onYear(y));
    headline.replaceChildren(s.yearLink.before, button, s.yearLink.after);
  }
  const nodes = [headline];
  if (s.rank) nodes.push(h("p", { class: "detail-rank", text: s.rank }));
  state.text.replaceChildren(...nodes);

  const k = ctx.meta.years.indexOf(ctx.year);
  const items = figureItems(state.county, k, ctx.meta.classes);
  state.figs.hidden = !items.length;
  state.figSource.hidden = !items.length;
  state.figs.dataset.count = String(items.length);
  state.figs.replaceChildren(...items.map((i) => figure(i.label, i.value, i.note)));

  drawHistory(state, ctx, s, animate);
  drawFlows(state, ctx);
  drawRank(state, ctx, s, animate);
  state.notes.replaceChildren(...s.notes.map((n) => h("p", { class: "state-note detail-note", text: n })));
}

/**
 * render(el, fips, {meta, counties, year, onSelect, onClear, onFlows, onYear})
 * onYear(y), when given, makes the year in a not-available headline a
 * button that calls it.
 * counties is counties.json ({years, counties}). Returns true when it built
 * a new detail (a new county), false when it updated the open one.
 */
export function render(el, fips, ctx) {
  if (!rowsOf(ctx.counties)[fips]) return false;
  el.hidden = false;
  const open = el.__detail;
  if (open && open.fips === fips) {
    update(el, open, ctx, { animate: true });
    return false;
  }
  const state = build(el, fips, ctx);
  update(el, state, ctx, { animate: false });
  return true;
}

// Close the detail.
export function clear(el) {
  el.__detail = null;
  el.hidden = true;
  el.replaceChildren();
}

// The heading, for moving focus after a new county opens.
export function heading(el) {
  return el.__detail ? el.__detail.heading : null;
}
