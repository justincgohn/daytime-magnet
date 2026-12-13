// The arrival view: the national lede, the county search box, the view
// switch and map, the ranked lists of biggest workday gains and losses, and
// the table of all counties.
//
// Pure helpers (countyRows, ranked, sortRows, topGain, ledeFor,
// cellText, barParts) are tested in tests/landing.test.mjs.
// render() and mountSearch() need a DOM; the map needs the d3 and topojson
// globals from vendor/.
//
// Nothing here keeps the selection or writes URLs. A pick in the search, a
// click on the map, or a click on a list or table row calls onSelect(fips);
// the page decides the rest.

import * as format from "./format.js";
import * as cite from "./cite.js";
import * as measure from "./measure.js";
import { nationalLede } from "./rules.js";
import { buildIndex, find, labelFor } from "./search.js";
import { createMap } from "./map.js";

// Counties in each ranked list.
export const LIST_SIZE = 10;
// The most search results shown at once.
export const SEARCH_LIMIT = 40;

const SOURCES = ["lodes", "popest"];
const NA = "Not available";
const TWO_DECIMALS = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const missing = (x) => x === null || x === undefined || Number.isNaN(x);

const rowsOf = (counties) => (counties && counties.counties ? counties.counties : counties || {});
const yearsOf = (counties, meta) => (meta && meta.years) || (counties && counties.years) || [];

// One row per county for `year`: {fips, name, state, label, pop, change,
// per100, jobs_per_res, outside_share}. Figures are null when not available.
export function countyRows(counties, meta, year) {
  const k = yearsOf(counties, meta).indexOf(year);
  const at = (a) => (k >= 0 && Array.isArray(a) ? a[k] ?? null : null);
  const classes = meta && meta.classes;
  const out = [];
  for (const [fips, c] of Object.entries(rowsOf(counties))) {
    if (!c) continue;
    const pop = at(c.pop);
    const d = measure.derive(at(c.j), at(c.r), at(c.i), pop, classes);
    out.push({
      fips,
      name: c.name,
      state: c.state,
      label: labelFor(c),
      pop,
      change: d.change,
      per100: d.per100,
      jobs_per_res: d.jobs_per_res,
      outside_share: d.outside_share,
    });
  }
  return out;
}

const byFips = (a, b) => (a.fips < b.fips ? -1 : a.fips > b.fips ? 1 : 0);

// The counties that gain and lose the most people on a workday. Gains hold
// only positive changes, losses only negative ones. A county with no value
// is left out. Ties go to the lower FIPS.
export function ranked(rows, size = LIST_SIZE) {
  const known = rows.filter((r) => !missing(r.change));
  const gains = known
    .filter((r) => r.change > 0)
    .sort((a, b) => b.change - a.change || byFips(a, b))
    .slice(0, size);
  const losses = known
    .filter((r) => r.change < 0)
    .sort((a, b) => a.change - b.change || byFips(a, b))
    .slice(0, size);
  return { gains, losses };
}

// The county that gained the most people, {name: label, change}, or null.
export function topGain(rows) {
  const [first] = ranked(rows, 1).gains;
  return first ? { name: first.label, change: first.change } : null;
}

// The national lede for `year`, from measure.national and the top gain.
export function ledeFor(counties, meta, year) {
  const k = yearsOf(counties, meta).indexOf(year);
  if (k < 0) return nationalLede({ year });
  const n = measure.national(rowsOf(counties), k);
  // The states left out come from meta.missing when it is there.
  const excluded = meta && meta.missing ? measure.missingNames(rowsOf(counties), meta, year) : n.excluded;
  return nationalLede({ ...n, excluded, year, top: topGain(countyRows(counties, meta, year)) });
}

// The lede's aria-live value. Muted while Play runs, so a screen reader does
// not read every year, and while a county is open, where the detail speaks.
export function ledeLive({ playing, open }) {
  return playing || open ? "off" : "polite";
}

// Rows sorted by a column, "ascending" or "descending". Missing values are
// always last; ties fall back to the label.
export function sortRows(rows, key, dir) {
  const sign = dir === "descending" ? -1 : 1;
  const text = key === "name" || key === "state";
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    const mx = missing(x);
    const my = missing(y);
    if (mx || my) return mx && my ? a.label.localeCompare(b.label) : mx ? 1 : -1;
    const c = text ? String(x).localeCompare(String(y)) : x - y;
    return c !== 0 ? sign * c : a.label.localeCompare(b.label);
  });
}

// The text of one table cell.
export function cellText(row, key) {
  const v = row[key];
  if (key === "name" || key === "state") return v ?? "";
  if (missing(v)) return NA;
  if (key === "change") return format.count(v);
  if (key === "per100") return format.signedPer100(v);
  if (key === "jobs_per_res") return TWO_DECIMALS.format(v);
  if (key === "outside_share") return format.pct(v);
  return String(v);
}

// A diverging bar on a track with zero in the middle, in percent of the
// track. `max` is the largest size shown, shared by both lists.
export function barParts(value, max) {
  const share = max > 0 ? Math.min(1, Math.abs(value) / max) : 0;
  const width = share * 50;
  return value < 0 ? { side: "bed", start: 50 - width, width } : { side: "draw", start: 50, width };
}

// ---------- DOM ----------

export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

export function bar(value, max) {
  const { side, start, width } = barParts(value, max);
  const fill = h("span", { class: `rank-bar-fill ${side}` });
  fill.style.left = `${start}%`;
  fill.style.width = `${width}%`;
  return h("span", { class: "rank-bar", "aria-hidden": "true" }, fill, h("span", { class: "rank-bar-zero" }));
}

function shortNote(k, side, year) {
  const word = side === "gains" ? "gained" : "lost";
  if (k === 0) return `No county ${word} people on a workday in ${year}.`;
  return `Only ${k} ${k === 1 ? "county" : "counties"} ${word} people on a workday in ${year}.`;
}

function list(title, rows, max, onSelect, id, side, year) {
  const head = h(
    "div",
    { class: "rank-head", "aria-hidden": "true" },
    h("span", { class: "rank-head-name", text: "County" }),
    h("span", { class: "rank-head-value", text: "People" }),
    h("span", { class: "rank-head-per", text: "Per 100" }),
  );
  const items = rows.map((r, i) => {
    const people = format.count(r.change);
    const per = format.signedPer100(r.per100);
    const button = h(
      "button",
      { type: "button", class: "rank-row rank-row-dm", "data-fips": r.fips },
      h("span", { class: "rank-num num", text: String(i + 1) }),
      h("span", { class: "rank-name", text: r.label }),
      bar(r.change, max),
      h("span", { class: "rank-value num", text: people }),
      h("span", { class: "rank-per num", text: per }),
    );
    button.setAttribute(
      "aria-label",
      `${r.label}: ${people} people on a workday, ${per === NA ? "per 100 residents not available" : `${per} per 100 residents`}`,
    );
    return h("li", {}, button);
  });
  const ol = h("ol", { class: "rank-list", "aria-labelledby": id }, ...items);
  ol.addEventListener("click", (event) => {
    const button = event.target.closest(".rank-row");
    if (button && onSelect) onSelect(button.dataset.fips);
  });
  const col = h("div", { class: "rank-col" }, h("h3", { class: "rank-title", id, text: title }));
  if (rows.length) col.append(head, ol);
  if (rows.length < LIST_SIZE) col.append(h("p", { class: "state-note", text: shortNote(rows.length, side, year) }));
  return col;
}

const COLUMNS = [
  { key: "name", label: "County", num: false },
  { key: "state", label: "State", num: false },
  { key: "change", label: "Workday change", num: true },
  { key: "per100", label: "Per 100 residents", num: true },
  { key: "jobs_per_res", label: "Jobs per working resident", num: true },
  { key: "outside_share", label: "Work outside the county", num: true },
];

const tableState = new WeakMap();

function fullTable(host, rows, onSelect) {
  const state = tableState.get(host) || { key: "change", dir: "descending" };
  tableState.set(host, state);
  const sorted = sortRows(rows, state.key, state.dir);

  const head = h(
    "tr",
    {},
    ...COLUMNS.map((c) => {
      const th = h("th", { scope: "col", class: c.num ? "num" : "" });
      if (state.key === c.key) th.setAttribute("aria-sort", state.dir);
      const mark = state.key === c.key ? (state.dir === "ascending" ? "▲" : "▼") : "";
      th.append(
        h(
          "button",
          { type: "button", class: "sort-button", "data-sort": c.key },
          c.label,
          h("span", { class: "sort-mark", "aria-hidden": "true", text: mark }),
        ),
      );
      return th;
    }),
  );

  const body = sorted.map((r) =>
    h(
      "tr",
      {},
      h("th", { scope: "row" }, h("button", { type: "button", class: "table-place", "data-fips": r.fips, text: r.name })),
      ...COLUMNS.slice(1).map((c) => h("td", { class: c.num ? "num" : "", text: cellText(r, c.key) })),
    ),
  );

  const table = h(
    "table",
    { class: "data-table county-table" },
    h("caption", { class: "visually-hidden", text: "All counties. Select a column heading to sort." }),
    h("thead", {}, head),
    h("tbody", {}, ...body),
  );
  table.addEventListener("click", (event) => {
    const sort = event.target.closest(".sort-button");
    if (sort) {
      const key = sort.dataset.sort;
      if (state.key === key) state.dir = state.dir === "ascending" ? "descending" : "ascending";
      else {
        state.key = key;
        state.dir = key === "name" || key === "state" ? "ascending" : "descending";
      }
      const fresh = fullTable(host, rows, onSelect);
      host.replaceChildren(fresh);
      fresh.querySelector(`[data-sort="${key}"]`).focus();
      return;
    }
    const place = event.target.closest(".table-place");
    if (place && onSelect) onSelect(place.dataset.fips);
  });
  return table;
}

// The ranked lists and the all-counties table for `year`, drawn in the
// lists section. The table is built only while it is open, and keeps its
// sort and its open state when the year changes.
function drawLists(section, { counties, meta, year, onSelect }) {
  const rows = countyRows(counties, meta, year);
  const { gains, losses } = ranked(rows);
  const max = Math.max(1, ...[...gains, ...losses].map((r) => Math.abs(r.change)));
  const source = cite.sourceLine(meta, SOURCES);

  let details = section.querySelector("details.all-counties");
  const open = details ? details.open : false;
  let tableHost = section.querySelector(".county-table-host");
  if (!tableHost) tableHost = h("div", { class: "table-scroll county-table-host" });

  section.replaceChildren(
    h("h2", { class: "exhibit-title", id: "lists-title", text: `Counties that gain and lose the most people on a workday, ${year}` }),
    h("p", {
      class: "dek",
      text: "Workday change is commute in minus commute out, in people. Per 100 residents is beside it.",
    }),
    h(
      "div",
      { class: "rank-grid exhibit-body" },
      list("Biggest workday gains", gains, max, onSelect, "rank-gains", "gains", year),
      list("Biggest workday losses", losses, max, onSelect, "rank-losses", "losses", year),
    ),
    h("p", { class: "source-line", text: source }),
  );

  const known = rows.filter((r) => !missing(r.change)).length;
  details = h("details", { class: "all-counties" });
  const summary = h("summary", { class: "button all-counties-summary", text: `See all ${format.count(rows.length).replace(/^\+/, "")} counties` });
  const note = known < rows.length
    ? ` ${format.count(rows.length - known).replace(/^\+/, "")} counties have no data for ${year} and are listed last.`
    : "";
  const fill = () => tableHost.replaceChildren(fullTable(tableHost, rows, onSelect));
  details.append(
    summary,
    h("p", { class: "dek", text: `Every county, ${year}. Select a column heading to sort, or a county name to see it.${note}` }),
    tableHost,
    h("p", { class: "source-line", text: source }),
  );
  if (open) fill();
  else tableHost.replaceChildren();
  details.addEventListener("toggle", () => {
    if (details.open && !tableHost.firstChild) fill();
  });
  details.open = open;
  section.append(details);
}

let comboCount = 0;

// Turn a text input into a combobox over every county. Arrow keys move
// through the list, Enter picks, Escape closes the list or clears the box.
export function mountSearch(input, { counties, aliases, onSelect }) {
  const index = buildIndex(counties, aliases);
  const id = `county-results-${++comboCount}`;
  const listbox = h("ul", { class: "search-results", id, role: "listbox", "aria-label": "Matching counties" });
  const note = h("p", { class: "search-note" });
  const popup = h("div", { class: "search-popup" }, listbox, note);
  popup.hidden = true;
  const status = h("p", { class: "visually-hidden", role: "status", "aria-live": "polite" });
  input.insertAdjacentElement("afterend", popup);
  popup.insertAdjacentElement("afterend", status);
  const wrap = h("div", { class: "search-wrap" });
  input.replaceWith(wrap);
  wrap.append(input, popup);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", id);
  input.setAttribute("aria-expanded", "false");

  let results = [];
  let active = -1;

  function close() {
    popup.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }

  function setActive(i) {
    active = i;
    const items = listbox.querySelectorAll("[role=option]");
    items.forEach((li, j) => li.setAttribute("aria-selected", String(j === i)));
    if (i >= 0 && items[i]) {
      input.setAttribute("aria-activedescendant", items[i].id);
      items[i].scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function update() {
    const found = find(index, input.value, SEARCH_LIMIT + 1);
    const more = found.length > SEARCH_LIMIT;
    results = found.slice(0, SEARCH_LIMIT);
    active = -1;
    if (!input.value.trim()) {
      listbox.replaceChildren();
      status.textContent = "";
      close();
      return;
    }
    listbox.replaceChildren(
      ...results.map((r, i) =>
        h(
          "li",
          { id: `${id}-${i}`, role: "option", "aria-selected": "false", class: "search-option", "data-index": String(i) },
          h("span", { class: "search-option-label", text: r.label }),
        ),
      ),
    );
    listbox.hidden = !results.length;
    note.textContent = !results.length
      ? "No county matches."
      : more
        ? `Showing the first ${SEARCH_LIMIT}. Type more to narrow the list.`
        : "";
    note.hidden = !note.textContent;
    popup.hidden = false;
    input.setAttribute("aria-expanded", "true");
    input.removeAttribute("aria-activedescendant");
    const n = results.length;
    status.textContent =
      n === 0 ? "No matches." : `${n}${more ? " or more" : ""} ${n === 1 ? "match" : "matches"}. Use the arrow keys to choose.`;
  }

  function pick(i) {
    const r = results[i];
    if (!r) return;
    input.value = r.label;
    close();
    status.textContent = `${r.label} selected.`;
    if (onSelect) onSelect(r.fips);
  }

  input.addEventListener("input", update);
  input.addEventListener("keydown", (event) => {
    const openNow = !popup.hidden;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!openNow) update();
      if (results.length) setActive(active < results.length - 1 ? active + 1 : 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!openNow) update();
      if (results.length) setActive(active > 0 ? active - 1 : results.length - 1);
    } else if (event.key === "Enter") {
      if (openNow && results.length) {
        event.preventDefault();
        pick(active >= 0 ? active : 0);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (openNow) close();
      else {
        input.value = "";
        listbox.replaceChildren();
        status.textContent = "";
      }
    } else if (event.key === "Home" || event.key === "End") {
      if (openNow && active >= 0 && results.length) {
        event.preventDefault();
        setActive(event.key === "Home" ? 0 : results.length - 1);
      }
    }
  });
  // mousedown keeps focus in the box, so the list does not close before the click.
  listbox.addEventListener("mousedown", (event) => event.preventDefault());
  listbox.addEventListener("click", (event) => {
    const li = event.target.closest(".search-option");
    if (li) pick(Number(li.dataset.index));
  });
  input.addEventListener("blur", () => close());
  input.addEventListener("focus", () => {
    if (input.value.trim() && popup.hidden) update();
  });

  return { close, input };
}

const mounted = new WeakMap();

// Find an element by id inside `el`, or make it and append it.
function part(el, id, make) {
  let node = el.querySelector(`#${id}`);
  if (!node) {
    node = make();
    node.id = id;
    el.append(node);
  }
  return node;
}

// Draw the arrival view in `el` (the page's main element, or any element
// that holds the page shell's parts by id: lede, search-input, view-change,
// view-outside, map, map-title, map-source, lists; missing parts are made).
//
// Options:
//   counties, meta, year     the data files and the year shown
//   onSelect(fips)           a county was picked in search, map, list or table
//   aliases                  aliases.json, for search (optional)
//   topo                     counties.topo.json; without it no map is drawn
//   view                     "change" (default) or "outside"
//   onYear, onView, onDirection, onHover, onPlay   passed on from the map
//
// The first call mounts search and the map. A later call on the same `el`
// redraws the lede and lists for its year and moves the map to it.
// Returns {map, search, setYear}.
export function render(el, opts) {
  const { counties, meta, onSelect } = opts;
  const years = yearsOf(counties, meta);
  let state = mounted.get(el);
  if (!state) {
    state = { map: null, search: null, year: null };
    mounted.set(el, state);
  }
  state.year = years.includes(opts.year) ? opts.year : years[years.length - 1];

  const lede = part(el, "lede", () => h("p", { class: "lede", "aria-live": "polite" }));
  const lists = part(el, "lists", () => h("section", { class: "exhibit rank-exhibit", "aria-labelledby": "lists-title" }));

  const draw = () => {
    lede.textContent = ledeFor(counties, meta, state.year);
    drawLists(lists, { counties, meta, year: state.year, onSelect });
  };

  if (!state.search) {
    const input = el.querySelector("#search-input");
    if (input) state.search = mountSearch(input, { counties, aliases: opts.aliases || {}, onSelect });
  }

  if (!state.map && opts.topo && globalThis.d3 && globalThis.topojson) {
    const mapEl = el.querySelector("#map");
    if (mapEl) {
      const change = el.querySelector("#view-change");
      const outside = el.querySelector("#view-outside");
      state.map = createMap(mapEl, {
        topo: opts.topo,
        counties,
        meta,
        year: state.year,
        view: opts.view,
        viewButtons: change && outside ? { change, outside } : undefined,
        titleEl: el.querySelector("#map-title") || undefined,
        onSelect: (fips) => onSelect && onSelect(fips),
        onHover: opts.onHover,
        onView: opts.onView,
        onDirection: opts.onDirection,
        onPlay: opts.onPlay,
        onYear: (y) => {
          state.year = y;
          draw();
          if (opts.onYear) opts.onYear(y);
        },
      });
      const source = el.querySelector("#map-source");
      if (source) cite.fillSourceLine(source, meta, SOURCES);
    }
  } else if (state.map) {
    state.map.setYear(state.year);
    if (opts.view) state.map.setView(opts.view);
  }

  draw();
  const status = el.querySelector("#load-status");
  if (status) status.textContent = "";

  return {
    map: state.map,
    search: state.search,
    setYear(y) {
      if (!years.includes(y)) return;
      state.year = y;
      if (state.map) state.map.setYear(y);
      draw();
    },
  };
}
