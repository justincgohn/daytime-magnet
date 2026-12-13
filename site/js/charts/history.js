// Commuting over time: commute in and commute out as two lines, the workday
// change as a third in the house accent, 2010 to the latest year. The
// selected year is marked. 2020 carries a one-line note on remote work.
// opts.breaks adds more dashed rules with notes in the same style, stacked
// above the 2020 note: for Michigan's neighbors, the year Michigan's files
// go missing.
// Years with no figures leave a gap in every line.
// D3 is a global from vendor/. Pure helpers are tested in tests/charts.test.mjs.

import { derive } from "../measure.js";
import { motionMs, observeResize, countTick, textWidth, chartSvg } from "./common.js";

export const REMOTE = { year: 2020, label: "Remote workers count at their employer's address" };

// The series, drawn in this order so the accent line sits on top.
export const SERIES = [
  { key: "cin", label: "Commute in" },
  { key: "cout", label: "Commute out" },
  { key: "change", label: "Workday change" },
];

const isNum = (x) => typeof x === "number" && Number.isFinite(x);

// [{year, cin, cout, change}] for every year, null where not available.
// county: one counties.json row ({j, r, i, pop}).
export function historyRows(county, years) {
  return years.map((year, k) => {
    const at = (a) => (county && Array.isArray(a) ? a[k] ?? null : null);
    const d = derive(at(county && county.j), at(county && county.r), at(county && county.i), null);
    return { year, cin: d.cin, cout: d.cout, change: d.change };
  });
}

// [lo, hi] over every value shown, always taking in zero. [0, 1] when none.
export function extentOf(rows) {
  let lo = 0;
  let hi = 0;
  let any = false;
  for (const r of rows) {
    for (const { key } of SERIES) {
      const v = r[key];
      if (!isNum(v)) continue;
      any = true;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  return any ? [lo, hi] : [0, 1];
}

/**
 * draw(el, {rows, year, label, breaks}, {animate})
 * rows: historyRows output. year: the selected year.
 * label: one sentence for screen readers.
 * breaks: optional [{year, label}], each drawn as a dashed rule and a note.
 */
export function draw(el, opts, { animate = true } = {}) {
  if (!opts) return;
  const d3 = globalThis.d3;
  el.__chartOpts = opts;
  observeResize(el, () => {
    if (el.__chartOpts) draw(el, el.__chartOpts, { animate: false });
  });

  const { rows, year } = opts;
  const width = Math.max(280, Math.floor(el.clientWidth || 640));
  const narrow = width < 520;
  const height = Math.round(Math.max(240, Math.min(340, width * 0.45)));
  const years = rows.map((r) => r.year);

  // The notes above the plot, top row first: each break, then 2020. A note
  // is two lines on a narrow chart.
  const notes = [];
  for (const b of opts.breaks || []) {
    if (!years.includes(b.year)) continue;
    const words = b.label.split(" ");
    const cut = Math.ceil(words.length / 2);
    notes.push({ year: b.year, lines: narrow ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [b.label] });
  }
  if (years.includes(REMOTE.year)) {
    notes.push({ year: REMOTE.year, lines: narrow ? ["Remote workers count", "at their employer's address"] : [REMOTE.label] });
  }
  const ROW = 14;
  const breakRows = notes.filter((d) => d.year !== REMOTE.year).reduce((n, d) => n + d.lines.length, 0);
  const margin = { top: (narrow ? 44 : 34) + breakRows * ROW, right: 14, bottom: 26, left: 44 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const x = d3.scaleLinear().domain([years[0], years[years.length - 1]]).range([0, plotW]);
  const [lo, hi] = extentOf(rows);
  const pad = (hi - lo || 1) * 0.06;
  const y = d3.scaleLinear().domain([lo < 0 ? lo - pad : 0, hi + pad]).nice(5).range([plotH, 0]);

  el.setAttribute("role", "img");
  if (opts.label) el.setAttribute("aria-label", opts.label);

  const { svg, first } = chartSvg(el, "history", ["grid", "remote", "zero", "lines", "x axis", "marker"]);
  svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);
  const g = svg.select("g.plot").attr("transform", `translate(${margin.left},${margin.top})`);
  const ms = animate && !first ? motionMs() : 0;
  const t = svg.transition().duration(ms).ease(d3.easeCubicOut);

  const yAxis = d3.axisLeft(y).ticks(Math.max(3, Math.round(plotH / 55))).tickSize(-plotW).tickPadding(6).tickFormat(countTick);
  g.select("g.grid").call(yAxis).call((sel) => sel.select(".domain").remove());

  const [y0, y1] = y.domain();
  g.select("g.zero").selectAll("line").data(y0 < 0 && y1 > 0 ? [0] : []).join("line")
    .attr("class", "history-zero").attr("x1", 0).attr("x2", plotW).attr("y1", y(0)).attr("y2", y(0));

  const step = plotW / Math.max(1, years.length - 1) < 30 ? 5 : 2;
  const ticks = years.filter((yr) => yr % step === 0);
  g.select("g.x").attr("transform", `translate(0,${plotH})`)
    .call(d3.axisBottom(x).tickValues(ticks).tickFormat(d3.format("d")).tickSizeOuter(0).tickPadding(6));

  // Each note: a dashed rule at its year and the words above the plot. The
  // words sit to the left of the rule when there is room. The last row ends
  // 22px above the plot, clear of the selected year's label.
  let row = -(margin.top - 12);
  const placed = notes.map((d) => {
    const nx = x(d.year);
    const w = Math.max(...d.lines.map((s) => textWidth(s, 11.5)));
    const left = nx - 4 >= w - margin.left;
    const out = { ...d, nx, left, y: row };
    row += d.lines.length * ROW;
    return out;
  });
  const remote = g.select("g.remote");
  remote.selectAll("line").data(placed, (d) => d.year).join("line")
    .attr("class", "history-remote").attr("x1", (d) => d.nx).attr("x2", (d) => d.nx).attr("y1", 0).attr("y2", plotH);
  const note = remote.selectAll("text").data(placed, (d) => d.year).join("text")
    .attr("class", "note")
    .attr("text-anchor", (d) => (d.left ? "end" : "start"))
    .attr("y", (d) => d.y);
  note.selectAll("tspan").data((d) => d.lines.map((s) => ({ s, d }))).join("tspan")
    .attr("x", ({ d }) => (d.left ? d.nx - 4 : d.nx + 4))
    .attr("dy", (_, k) => (k === 0 ? 0 : "1.15em"))
    .text(({ s }) => s);

  const line = (k) => d3.line().defined((r) => isNum(r[k])).x((r) => x(r.year)).y((r) => y(r[k]));
  g.select("g.lines").selectAll("path").data(SERIES.map((s) => s.key)).join("path")
    .attr("class", (k) => `history-line ${k}`)
    .transition(t)
    .attr("d", (k) => line(k)(rows));

  // A year with figures on only one side of a gap shows as a dot.
  const lone = [];
  rows.forEach((r, k) => {
    const prev = rows[k - 1];
    const next = rows[k + 1];
    for (const { key } of SERIES) {
      if (isNum(r[key]) && !(prev && isNum(prev[key])) && !(next && isNum(next[key]))) lone.push({ id: `${key}${r.year}`, key, year: r.year, v: r[key] });
    }
  });
  g.select("g.lines").selectAll("circle").data(lone, (d) => d.id).join("circle")
    .attr("class", (d) => `history-lone ${d.key}`).attr("r", 2.5)
    .attr("cx", (d) => x(d.year)).attr("cy", (d) => y(d.v));

  // The selected year: a rule, a dot on each line with a value, the year above.
  const sel = rows.find((r) => r.year === year);
  const mk = g.select("g.marker");
  const mx = sel ? x(sel.year) : 0;
  mk.selectAll("line").data(sel ? [0] : []).join("line")
    .attr("class", "history-marker").attr("y1", -4).attr("y2", plotH)
    .transition(t).attr("x1", mx).attr("x2", mx);
  const dots = sel ? SERIES.filter((s) => isNum(sel[s.key])).map((s) => ({ k: s.key, v: sel[s.key] })) : [];
  mk.selectAll("circle").data(dots, (d) => d.k).join("circle")
    .attr("class", (d) => `history-dot ${d.k}`).attr("r", 3.5)
    .transition(t).attr("cx", mx).attr("cy", (d) => y(d.v));
  const markText = sel ? String(sel.year) : "";
  const half = textWidth(markText) / 2;
  mk.selectAll("text").data(sel ? [markText] : []).join("text")
    .attr("class", "label-strong").attr("text-anchor", "middle").attr("y", -8).text((d) => d)
    .transition(t).attr("x", Math.min(plotW + margin.right - half, Math.max(half - margin.left, mx)));
  if (ms === 0) d3.timerFlush();
}
