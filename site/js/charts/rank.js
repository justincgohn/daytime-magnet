// Where it ranks: every county with figures for the year as a dot on one
// line of workday change per 100 residents, with the county marked and
// labeled. The axis is clipped to the 2.5th to 97.5th percentiles, widened
// to reach the county and zero; counties beyond the edges are counted at
// each end.
// D3 is a global from vendor/. Pure helpers are tested in tests/charts.test.mjs.

import { derive } from "../measure.js";
import { signedPer100 } from "../format.js";
import { motionMs, observeResize, textWidth, chartSvg } from "./common.js";

const isNum = (x) => typeof x === "number" && Number.isFinite(x);

// Map of fips -> per 100 residents for every county with figures in `year`.
// core: counties.json ({years, counties}).
export function rankValues(core, year) {
  const out = new Map();
  const k = core && core.years ? core.years.indexOf(year) : -1;
  if (k < 0) return out;
  for (const [fips, c] of Object.entries(core.counties)) {
    const v = derive(c.j?.[k], c.r?.[k], c.i?.[k], c.pop?.[k]).per100;
    if (isNum(v)) out.set(fips, v);
  }
  return out;
}

// Linear-interpolated quantile of numbers (not sorted in place).
export function quantile(values, q) {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

// The strip's domain: 2.5th to 97.5th percentile, widened to the county and 0.
export function stripDomain(values, subject) {
  let lo = quantile(values, 0.025);
  let hi = quantile(values, 0.975);
  if (isNum(subject)) {
    lo = Math.min(lo, subject);
    hi = Math.max(hi, subject);
  }
  return [Math.min(lo, 0), Math.max(hi, 0)];
}

// Axis labels: whole numbers with a sign, zero without one.
export function per100Tick(v) {
  return signedPer100(v);
}

const GOLDEN = 0.6180339887;

/**
 * draw(el, {values: Map, key, name, label})
 */
export function draw(el, opts, { animate = true } = {}) {
  if (!opts) return;
  const d3 = globalThis.d3;
  el.__chartOpts = opts;
  observeResize(el, () => {
    if (el.__chartOpts) draw(el, el.__chartOpts, { animate: false });
  });

  const { values, key, name } = opts;
  const all = [...values.values()];
  const subject = values.get(key);
  const width = Math.max(280, Math.floor(el.clientWidth || 640));
  const narrow = width < 520;
  const margin = { top: 34, right: 12, bottom: 54, left: 12 };
  const band = narrow ? 56 : 64;
  const height = margin.top + band + margin.bottom;
  const plotW = width - margin.left - margin.right;

  const [lo, hi] = stripDomain(all, subject);
  const x = d3.scaleLinear().domain([lo, hi]).range([0, plotW]);

  el.setAttribute("role", "img");
  if (opts.label) el.setAttribute("aria-label", opts.label);

  const { svg, first } = chartSvg(el, "rank", ["zero", "dots", "edges", "x axis", "subject"]);
  svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);
  const g = svg.select("g.plot").attr("transform", `translate(${margin.left},${margin.top})`);
  const ms = animate && !first ? motionMs() : 0;
  const t = svg.transition().duration(ms).ease(d3.easeCubicOut);

  // Every county but this one as one path of small dots, jittered.
  const r = narrow ? 1.6 : 2;
  let d = "";
  let i = 0;
  let below = 0;
  let above = 0;
  for (const [k, v] of values) {
    i += 1;
    if (k === key) continue;
    if (v < lo) { below += 1; continue; }
    if (v > hi) { above += 1; continue; }
    const cx = x(v);
    const cy = 4 + ((i * GOLDEN) % 1) * (band - 8);
    d += `M${(cx - r).toFixed(1)},${cy.toFixed(1)}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
  }
  g.select("g.dots").selectAll("path").data([d]).join("path").attr("class", "rank-dots").attr("d", (s) => s);

  g.select("g.zero").selectAll("line").data([0]).join("line")
    .attr("class", "rank-zero").attr("x1", x(0)).attr("x2", x(0)).attr("y1", -4).attr("y2", band);
  g.select("g.zero").selectAll("text").data(["Even"]).join("text")
    .attr("class", "note").attr("text-anchor", "middle").attr("x", x(0)).attr("y", band + 30).text((s) => s);

  const edges = [];
  if (below) edges.push({ side: "lo", text: `${below} further below` });
  if (above) edges.push({ side: "hi", text: `${above} further above` });
  g.select("g.edges").selectAll("text").data(edges, (e) => e.side).join("text")
    .attr("class", "note")
    .attr("text-anchor", (e) => (e.side === "lo" ? "start" : "end"))
    .attr("x", (e) => (e.side === "lo" ? 0 : plotW))
    // Drop a line when the count would run into "Even".
    .attr("y", (e) => {
      const w = textWidth(e.text);
      const evenHalf = textWidth("Even") / 2 + 6;
      const clash = e.side === "lo" ? x(0) - evenHalf < w : x(0) + evenHalf > plotW - w;
      return band + (clash ? 46 : 30);
    })
    .text((e) => e.text);

  g.select("g.x").attr("transform", `translate(0,${band})`)
    .call(d3.axisBottom(x).ticks(narrow ? 4 : 7).tickFormat(per100Tick).tickSizeOuter(0).tickPadding(6));

  // This county: a diamond on the center line, labeled above.
  const sg = g.select("g.subject");
  const has = isNum(subject);
  const sx = has ? x(subject) : 0;
  const text = has ? `${name}: ${signedPer100(subject)}` : "";
  const half = textWidth(text) / 2 + 2;
  const lx = Math.min(plotW - half, Math.max(half, sx));
  sg.selectAll("line").data(has ? [0] : []).join("line")
    .attr("class", "rank-subject-rule").attr("y1", -2).attr("y2", band)
    .transition(t).attr("x1", sx).attr("x2", sx);
  sg.selectAll("path").data(has ? [0] : []).join("path")
    .attr("class", "rank-subject").attr("d", d3.symbol(d3.symbolDiamond, narrow ? 70 : 90)())
    .transition(t).attr("transform", `translate(${sx},${band / 2})`);
  sg.selectAll("text").data(has ? [text] : []).join("text")
    .attr("class", "label-strong").attr("text-anchor", "middle").attr("y", -20).text((s) => s)
    .transition(t).attr("x", lx);
  if (ms === 0) d3.timerFlush();
}
