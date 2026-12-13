// The county map: two views, a year slider with play, a class scale, hover
// labels, click to select, zoom by buttons or pinch, and flow lines from a
// selected county to its top partner counties.
//
// Pure helpers (fillFor, changeLabels, outsideLabels, valueFor, hoverText,
// sliderRange, classSummary) are tested in tests/map.test.mjs. createMap
// needs the d3 and topojson globals from vendor/.
//
// Selection, flow data and URLs are not kept here. select() and showFlows()
// only draw; the page decides what is selected and loads its flows.

import { CLASS_LABELS, classOf, outsideClassOf, derive } from "./measure.js";
import { per100, pct } from "./format.js";
import { arcPath, widthScale } from "./flows.js";

const W = 975;
const H = 610;
const PLAY_MS = 900;
const MAX_ZOOM = 8;
const MINUS = "−";

const CHANGE_FILLS = ["--bed-2", "--bed-1", "--even", "--draw-1", "--draw-2"];

function missing(x) {
  return x === null || x === undefined || Number.isNaN(x);
}

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

// A cut written for a label: a true minus sign, no plus sign.
function cutText(x) {
  return x < 0 ? `${MINUS}${WHOLE.format(-x)}` : WHOLE.format(x);
}

// Class 0 to 4 for a value in a view, or null when missing. The boundary
// rules live in measure.js.
function classIndex(value, cuts, view) {
  return view === "outside" ? outsideClassOf(value, cuts) : classOf(value, cuts);
}

// The CSS variable for a value's class. Change view: "--bed-2", "--bed-1",
// "--even", "--draw-1", "--draw-2" from strong bedroom to strong draw.
// Outside view: "--out-0" to "--out-4". "--na" when missing. `cuts` are
// meta.classes.change or meta.classes.outside, to match the view.
export function fillFor(value, cuts, view) {
  const k = classIndex(value, cuts, view);
  if (k === null) return "--na";
  return view === "outside" ? `--out-${k}` : CHANGE_FILLS[k];
}

// The range of each change class. A value on a cut goes to the class nearer
// zero, so -15 is in "-15 to under -5" and 15 is in "Over 5 to 15".
export function changeLabels(cuts) {
  const [c1, c2, c3, c4] = cuts.map(cutText);
  return [`Under ${c1}`, `${c1} to under ${c2}`, `${c2} to ${c3}`, `Over ${c3} to ${c4}`, `Over ${c4}`];
}

// The range of each outside class. A value on a break goes to the lower class.
export function outsideLabels(breaks) {
  const [b1, b2, b3, b4] = breaks.map(cutText);
  return [`${b1}% or under`, `Over ${b1}% to ${b2}%`, `Over ${b2}% to ${b3}%`, `Over ${b3}% to ${b4}%`, `Over ${b4}%`];
}

// Workday change per 100 residents (change view) or share of working
// residents who work outside the county (outside view) for one county and
// year, or null. `core` is counties.json.
export function valueFor(core, fips, year, view) {
  const c = core && core.counties ? core.counties[fips] : null;
  const k = core && core.years ? core.years.indexOf(year) : -1;
  if (!c || k < 0) return null;
  const d = derive(c.j[k], c.r[k], c.i[k], c.pop[k]);
  return view === "outside" ? d.outside_share : d.per100;
}

// The three lines of the hover label: county with state, value with its unit,
// and the class label. Empty class label when not available.
export function hoverText(county, value, view, cuts, year) {
  const place = county ? (county.state ? `${county.name}, ${county.state}` : county.name) : "Unknown county";
  if (missing(value)) return { place, value: `Not available for ${year}`, label: "" };
  const k = classIndex(value, cuts, view);
  if (view === "outside") {
    return {
      place,
      value: `${pct(value)} of working residents work outside the county`,
      label: outsideLabels(cuts)[k],
    };
  }
  const shown = per100(Math.abs(value));
  const signed = shown === "0" ? "0" : `${value > 0 ? "+" : MINUS}${shown}`;
  return { place, value: `${signed} per 100 residents on a workday`, label: CLASS_LABELS[k] };
}

// Slider limits: the first to the latest year in meta.
export function sliderRange(meta) {
  const ys = meta.years;
  return { min: ys[0], max: ys[ys.length - 1] };
}

// Plain words for the svg's aria-label: how many counties fall in each class.
export function classSummary(counts, view, cuts) {
  if (view === "outside") {
    return outsideLabels(cuts)
      .map((n, i) => `${WHOLE.format(counts[i])} at ${n.charAt(0).toLowerCase()}${n.slice(1)}`)
      .join(", ");
  }
  return CLASS_LABELS.map((n, i) => `${WHOLE.format(counts[i])} ${n.toLowerCase()}`).join(", ");
}

// ---------- DOM ----------

const reduceMotion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
function motionMs() {
  return reduceMotion && reduceMotion.matches ? 0 : 250;
}

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

const TITLES = {
  change: "Workday population change per 100 residents, by county",
  outside: "Share of working residents who work outside their county",
};

const SCALE_TITLES = {
  change: "Workday change per 100 residents",
  outside: "Share of working residents who work outside the county",
};

const DIRECTIONS = {
  in: "Where its workers live",
  out: "Where its residents work",
};

let instance = 0;

// Draw the map in `el`. Options:
//   topo, counties, meta           the data files (counties is counties.json)
//   viewButtons {change, outside}  an existing two-button control (optional;
//                                  the map makes one if left out)
//   titleEl                        exhibit title to keep in step with the view
//   year, view                     drawn first (latest year and change if left out)
//   onSelect(fips)                 a county was clicked or tapped
//   onHover(fips|null)             the pointer entered or left a county
//   onYear(y), onView(v)           the reader moved the slider or switched view
//   onPlay(playing)                Play started (true) or stopped (false)
//   onDirection(d)                 the reader switched flow direction, "in" or
//                                  "out"; the page answers with showFlows()
// Returns {setYear, setView, select, showFlows, destroy}.
export function createMap(el, opts) {
  const { d3, topojson } = globalThis;
  const { topo, counties: core, meta } = opts;
  const range = sliderRange(meta);
  const years = meta.years;
  const id = `dm-map-${++instance}`;
  let year = years.includes(opts.year) ? opts.year : range.max;
  let view = opts.view === "outside" ? "outside" : "change";
  let direction = "in";
  let selected = null;
  let timer = null;

  const cutsFor = (v) => (v === "outside" ? meta.classes.outside : meta.classes.change);
  const rows = core.counties;

  // Shapes, projected once into a fixed 975 by 610 frame.
  const features = topojson.feature(topo, topo.objects.counties).features;
  const byId = new Map(features.map((f) => [String(f.id), f]));
  const projection = d3.geoAlbersUsa().fitSize([W, H], { type: "FeatureCollection", features });
  const path = d3.geoPath(projection);

  // Centroid on the projection, or null for a county off it.
  const centroids = new Map();
  function centroidOf(fips) {
    if (!centroids.has(fips)) {
      const f = byId.get(fips);
      const c = f ? path.centroid(f) : null;
      centroids.set(fips, c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? c : null);
    }
    return centroids.get(fips);
  }

  // ---------- Layout ----------
  const box = h("div", { class: "map-box" });
  const label = h("div", { class: "map-label", "aria-hidden": "true" });
  label.hidden = true;

  const zoomIn = h("button", { type: "button", class: "map-zoom-button", "aria-label": "Zoom in", text: "+" });
  const zoomOut = h("button", { type: "button", class: "map-zoom-button", "aria-label": "Zoom out", text: MINUS });
  const zoomReset = h("button", { type: "button", class: "map-zoom-button map-zoom-reset", text: "Reset" });
  zoomReset.setAttribute("aria-label", "Reset zoom");
  const zoomBar = h("div", { class: "map-zoom no-print", role: "group", "aria-label": "Map zoom" }, zoomIn, zoomOut, zoomReset);

  // Flow direction, shown only while a county is selected. It sits below the
  // map, so showing it never moves the county under the pointer.
  const dirButtons = {};
  for (const d of ["in", "out"]) {
    dirButtons[d] = h("button", { type: "button", class: "toggle-button", text: DIRECTIONS[d] });
    dirButtons[d].setAttribute("aria-pressed", String(d === direction));
  }
  const flowBar = h(
    "div",
    { class: "map-flow-bar" },
    h("div", { class: "toggle", role: "group", "aria-label": "Flow lines" }, dirButtons.in, dirButtons.out),
  );
  flowBar.hidden = true;
  for (const d of ["in", "out"]) {
    dirButtons[d].addEventListener("click", () => {
      if (direction === d) return;
      setDirection(d);
      if (opts.onDirection) opts.onDirection(d);
    });
  }

  const play = h("button", { type: "button", class: "button map-play no-print", text: "Play" });
  play.setAttribute("aria-label", "Play the years");
  const sliderId = `${id}-year`;
  const slider = h("input", {
    type: "range",
    id: sliderId,
    class: "map-slider",
    min: String(range.min),
    max: String(range.max),
    step: "1",
  });
  slider.value = String(year);
  const yearOut = h("output", { class: "map-year", for: sliderId });
  const time = h(
    "div",
    { class: "map-time" },
    play,
    h("label", { class: "field-label map-slider-label", for: sliderId, text: "Year" }),
    h("span", { class: "map-range-end", "aria-hidden": "true", text: String(range.min) }),
    slider,
    h("span", { class: "map-range-end", "aria-hidden": "true", text: String(range.max) }),
    h("span", { class: "map-readout" }, yearOut),
  );

  const scaleTitle = h("p", { class: "map-scale-title" });
  const classList = h("ol", { class: "map-classes" });
  const classWrap = h("div", { class: "map-classes-wrap" }, classList);
  const naKey = h(
    "div",
    { class: "map-na-key" },
    h("span", { class: "swatch na", "aria-hidden": "true" }),
    "Not available",
  );
  const scale = h("div", { class: "map-scale" }, scaleTitle, h("div", { class: "map-scale-row" }, classWrap, naKey));

  const stage = h("div", { class: "map-stage" }, box);
  el.replaceChildren(stage, flowBar, time, scale);

  // ---------- View control ----------
  let buttons = opts.viewButtons;
  if (!buttons) {
    const changeB = h("button", { type: "button", class: "toggle-button", text: "Workday change" });
    const outsideB = h("button", { type: "button", class: "toggle-button", text: "Work outside the county" });
    el.prepend(h("div", { class: "toggle", role: "group", "aria-label": "Map view" }, changeB, outsideB));
    buttons = { change: changeB, outside: outsideB };
  }
  for (const v of ["change", "outside"]) {
    buttons[v].addEventListener("click", () => {
      if (view === v) return;
      setView(v);
      if (opts.onView) opts.onView(v);
    });
  }

  // ---------- SVG ----------
  const svg = d3
    .select(box)
    .append("svg")
    .attr("viewBox", `0 0 ${W} ${H}`)
    .attr("preserveAspectRatio", "xMidYMid meet")
    .attr("role", "img");

  const pattern = svg
    .append("defs")
    .append("pattern")
    .attr("id", `${id}-hatch`)
    .attr("patternUnits", "userSpaceOnUse")
    .attr("patternTransform", "rotate(45)");
  const hatchBg = pattern.append("rect").attr("class", "map-hatch-bg");
  const hatchLine = pattern.append("line").attr("class", "map-hatch-line");
  const hatchUrl = `url(#${id}-hatch)`;

  // Drawing order: fills, borders, partner outlines, flow lines, the
  // selected outline, the hover outline. The hover label is HTML above all.
  const g = svg.append("g");
  const countyPaths = g
    .append("g")
    .attr("class", "map-counties")
    .selectAll("path")
    .data(features)
    .join("path")
    .attr("class", "map-county")
    .attr("d", path);

  g.append("path")
    .attr("class", "map-states")
    .attr("d", path(topojson.mesh(topo, topo.objects.states, (a, b) => a !== b)));
  g.append("path")
    .attr("class", "map-nation")
    .attr("d", path(topojson.mesh(topo, topo.objects.states, (a, b) => a === b)));

  const partnerPath = g.append("path").attr("class", "map-partners");
  const flowGroup = g.append("g").attr("class", "map-flows");
  const selectPath = g.append("path").attr("class", "map-selected");
  const hoverPath = g.append("path").attr("class", "map-hover");

  // ---------- Hatch at screen scale ----------
  // The pattern lives in map units, so it is resized to keep about 5 screen
  // pixels between lines at any width and zoom.
  let zoomK = 1;
  function updateHatch() {
    const px = box.clientWidth / W || 1;
    const u = 1 / (px * zoomK);
    const size = 5 * u;
    pattern.attr("width", size).attr("height", size);
    hatchBg.attr("width", size).attr("height", size);
    hatchLine
      .attr("x1", size / 2)
      .attr("x2", size / 2)
      .attr("y1", 0)
      .attr("y2", size)
      .attr("stroke-width", 1.1 * u);
  }
  const resizer = typeof ResizeObserver === "function" ? new ResizeObserver(updateHatch) : null;
  if (resizer) resizer.observe(box);

  // ---------- Fill ----------
  function render() {
    const cuts = cutsFor(view);
    const prefix = view === "outside" ? "out" : "cls";
    const counts = [0, 0, 0, 0, 0];
    let na = 0;
    countyPaths.each(function (f) {
      const k = classIndex(valueFor(core, String(f.id), year, view), cuts, view);
      if (k === null) {
        na += 1;
        this.setAttribute("class", "map-county na");
        this.style.fill = hatchUrl;
      } else {
        counts[k] += 1;
        this.setAttribute("class", `map-county ${prefix}-${k}`);
        this.style.fill = "";
      }
    });

    svg.attr(
      "aria-label",
      `Map of ${WHOLE.format(features.length)} counties, ${year}, ${SCALE_TITLES[view].toLowerCase()}. ${classSummary(counts, view, cuts)}. ${WHOLE.format(na)} not available.`,
    );

    yearOut.textContent = String(year);
    slider.value = String(year);
    slider.setAttribute("aria-valuetext", String(year));
    renderScale();
    if (hovered) showLabel(hovered, lastPoint);
  }

  function renderScale() {
    const cuts = cutsFor(view);
    scaleTitle.textContent = SCALE_TITLES[view];
    const ranges = view === "outside" ? outsideLabels(cuts) : changeLabels(cuts);
    classList.replaceChildren(
      ...ranges.map((r, i) => {
        const bar = h("span", { class: "map-class-bar", "aria-hidden": "true" });
        bar.style.background = `var(${view === "outside" ? `--out-${i}` : CHANGE_FILLS[i]})`;
        const li = h("li", { class: "map-class" }, bar);
        if (view === "change") li.append(h("span", { class: "map-class-name", text: CLASS_LABELS[i] }));
        li.append(h("span", { class: view === "change" ? "map-class-range" : "map-class-name", text: r }));
        return li;
      }),
    );
    classList.setAttribute("aria-label", SCALE_TITLES[view]);
  }

  // ---------- Hover and select ----------
  let hovered = null;
  let lastPoint = [0, 0];

  function showLabel(f, [x, y]) {
    const key = String(f.id);
    const t = hoverText(rows[key], valueFor(core, key, year, view), view, cutsFor(view), year);
    label.replaceChildren(
      h("strong", { class: "map-label-place", text: t.place }),
      h("span", { text: t.value }),
      ...(t.label ? [h("span", { class: "map-label-class", text: t.label })] : []),
    );
    label.hidden = false;
    const bw = box.clientWidth;
    const lw = label.offsetWidth;
    const lh = label.offsetHeight;
    let left = x + 14;
    if (left + lw > bw) left = Math.max(0, x - 14 - lw);
    let top = y - lh - 10;
    if (top < 0) top = y + 16;
    label.style.left = `${left}px`;
    label.style.top = `${top}px`;
  }

  function pointIn(event) {
    const r = box.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top];
  }

  function enter(event, f) {
    if (hovered !== f) {
      hovered = f;
      hoverPath.attr("d", path(f));
      if (opts.onHover) opts.onHover(String(f.id));
    }
    lastPoint = pointIn(event);
    showLabel(f, lastPoint);
  }

  function leave() {
    if (!hovered) return;
    hovered = null;
    hoverPath.attr("d", null);
    label.hidden = true;
    if (opts.onHover) opts.onHover(null);
  }

  // Mouse and pen show the label on hover. Touch fires pointerenter just
  // before pointerdown, so touch is handled in pointerdown alone: a tap opens
  // the label and a second tap on the same county closes it.
  countyPaths
    .on("pointerenter", (event, f) => {
      if (event.pointerType !== "touch") enter(event, f);
    })
    .on("pointermove", (event, f) => {
      lastPoint = pointIn(event);
      if (hovered === f) showLabel(f, lastPoint);
    })
    .on("pointerdown", (event, f) => {
      if (event.pointerType !== "touch") return;
      if (hovered === f && !label.hidden) leave();
      else enter(event, f);
    })
    .on("pointerleave", (event) => {
      if (event.pointerType === "mouse") leave();
    })
    .on("click", (event, f) => {
      if (opts.onSelect) opts.onSelect(String(f.id));
    });
  box.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") leave();
  });
  // A tap anywhere outside a county closes the label.
  const tapOutside = (event) => {
    if (event.pointerType !== "touch") return;
    if (!(event.target instanceof Element) || !event.target.closest(".map-county")) leave();
  };
  document.addEventListener("pointerdown", tapOutside);
  // A touch that turns into a page scroll or a pinch is cancelled: close the label.
  box.addEventListener("pointercancel", (event) => {
    if (event.pointerType === "touch") leave();
  });

  // ---------- Zoom ----------
  // Buttons and pinch only. The scroll wheel, double click and double tap are
  // left to the page. Every touchstart reaches d3-zoom, because a pinch starts
  // as two separate touchstarts and d3 must see the first finger. At full view
  // a one-finger touchmove is stopped before d3 sees it, so d3 never cancels
  // it and the page scrolls (CSS touch-action is pan-x pan-y there).
  const zoom = d3
    .zoom()
    .scaleExtent([1, MAX_ZOOM])
    .extent([
      [0, 0],
      [W, H],
    ])
    .translateExtent([
      [0, 0],
      [W, H],
    ])
    .filter((event) => {
      if (event.type === "wheel" || event.type === "dblclick") return false;
      return !event.ctrlKey && !event.button;
    })
    .on("zoom", (event) => {
      zoomK = event.transform.k;
      g.attr("transform", event.transform);
      if (event.sourceEvent && event.sourceEvent.type === "touchmove") leave();
      box.classList.toggle("is-zoomed", zoomK > 1);
      updateHatch();
    });
  svg.call(zoom).on("dblclick.zoom", null);
  box.addEventListener(
    "touchmove",
    (event) => {
      if (zoomK <= 1 && event.touches.length < 2) event.stopPropagation();
    },
    { capture: true, passive: true },
  );

  const zoomBy = (factor) => svg.transition().duration(motionMs()).call(zoom.scaleBy, factor);
  zoomIn.addEventListener("click", () => zoomBy(1.6));
  zoomOut.addEventListener("click", () => zoomBy(1 / 1.6));
  zoomReset.addEventListener("click", () => svg.transition().duration(motionMs()).call(zoom.transform, d3.zoomIdentity));
  box.append(label);
  stage.append(zoomBar);

  // ---------- Years ----------
  function nearestYear(y) {
    const n = Number(y);
    if (!Number.isFinite(n)) return range.max;
    return years.reduce((best, e) => (Math.abs(e - n) < Math.abs(best - n) ? e : best), range.max);
  }

  function stop() {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
    play.textContent = "Play";
    play.setAttribute("aria-label", "Play the years");
    if (opts.onPlay) opts.onPlay(false);
  }

  function step() {
    const i = years.indexOf(year);
    if (i < 0 || i >= years.length - 1) {
      stop();
      return;
    }
    year = years[i + 1];
    render();
    if (opts.onYear) opts.onYear(year);
    if (year === range.max) stop();
  }

  play.addEventListener("click", () => {
    if (timer !== null) {
      stop();
      return;
    }
    // From the latest year there is nothing left to play, so start over.
    if (year >= range.max) {
      year = range.min;
      render();
      if (opts.onYear) opts.onYear(year);
    }
    play.textContent = "Pause";
    play.setAttribute("aria-label", "Pause");
    timer = setInterval(step, PLAY_MS);
    if (opts.onPlay) opts.onPlay(true);
  });

  slider.addEventListener("input", () => {
    stop();
    const y = nearestYear(slider.value);
    if (y === year) return;
    year = y;
    render();
    if (opts.onYear) opts.onYear(year);
  });

  // ---------- Flows ----------
  function setDirection(d) {
    direction = d === "out" ? "out" : "in";
    for (const k of ["in", "out"]) dirButtons[k].setAttribute("aria-pressed", String(k === direction));
  }

  // Lines from the selected county to each partner in `list` ([[fips,
  // workers], ...]). "in" runs partner to county (where its workers live),
  // "out" county to partner (where its residents work). A partner off the
  // projection, or the county itself, is skipped. Thick lines are drawn
  // first so thin ones stay visible on top.
  function showFlows(list, dir) {
    if (dir) setDirection(dir);
    const home = selected ? centroidOf(selected) : null;
    const lines = [];
    const partners = [];
    if (home && Array.isArray(list)) {
      for (const [fips, workers] of list) {
        const key = String(fips);
        if (key === selected || missing(workers)) continue;
        const c = centroidOf(key);
        if (!c) continue;
        lines.push({ key, workers, d: direction === "in" ? arcPath(c, home) : arcPath(home, c) });
        partners.push(byId.get(key));
      }
    }
    const width = widthScale(Math.max(0, ...lines.map((l) => l.workers)));
    lines.sort((a, b) => b.workers - a.workers || (a.key < b.key ? -1 : 1));
    flowGroup.attr("data-direction", direction);
    flowGroup
      .selectAll("g.map-flow")
      .data(lines, (l) => l.key)
      .join((enterSel) => {
        const one = enterSel.append("g").attr("class", "map-flow");
        one.append("path").attr("class", "map-flow-halo");
        one.append("path").attr("class", "map-flow-line");
        return one;
      })
      .order()
      .each(function (l) {
        const w = width(l.workers);
        d3.select(this).attr("data-fips", l.key);
        d3.select(this).select(".map-flow-halo").attr("d", l.d).style("stroke-width", `${w + 2}px`);
        d3.select(this).select(".map-flow-line").attr("d", l.d).style("stroke-width", `${w}px`);
      });
    partnerPath.attr(
      "d",
      partners.length ? path({ type: "FeatureCollection", features: partners }) : null,
    );
  }

  // ---------- Public ----------
  function setYear(y) {
    stop();
    year = nearestYear(y);
    render();
  }

  function setView(v) {
    view = v === "outside" ? "outside" : "change";
    for (const k of ["change", "outside"]) buttons[k].setAttribute("aria-pressed", String(k === view));
    if (opts.titleEl) opts.titleEl.textContent = TITLES[view];
    render();
  }

  // Outline one county and show the flow direction control, or clear both
  // (and any flow lines) with null.
  function select(fips) {
    const f = fips == null ? null : byId.get(String(fips));
    selected = f ? String(fips) : null;
    selectPath.attr("d", f ? path(f) : null);
    flowBar.hidden = !selected;
    if (!selected) showFlows(null);
  }

  setView(view);
  updateHatch();
  // Stops play and removes the observers and listeners that outlive el.
  function destroy() {
    stop();
    if (resizer) resizer.disconnect();
    document.removeEventListener("pointerdown", tapOutside);
  }

  return { setYear, setView, select, showFlows, destroy };
}
