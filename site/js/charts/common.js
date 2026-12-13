// Shared chart helpers: motion, resize, print width, axis labels, label
// spacing. Copied from Building Gap's charts/common.js; the axis label is
// a count of people here, with a true minus sign.

const reduce = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

// 300 ms, or none when the reader prefers reduced motion.
export function motionMs() {
  return reduce && reduce.matches ? 0 : 300;
}

const watched = new WeakMap();
let observer = null;
const charts = new Set();

// Redraw a chart when its container changes width.
export function observeResize(el, redraw) {
  if (typeof ResizeObserver !== "function") return;
  if (!observer) {
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const rec = watched.get(entry.target);
        if (!rec) continue;
        const w = Math.floor(entry.contentRect.width);
        if (w && w !== rec.width) {
          rec.width = w;
          rec.redraw();
        }
      }
    });
  }
  const rec = watched.get(el);
  if (rec) {
    rec.redraw = redraw;
    return;
  }
  watched.set(el, { width: Math.floor(el.clientWidth), redraw });
  charts.add(el);
  observer.observe(el);
}

// Printing. Before printing, each chart is redrawn at its share of the
// printed width, so 12 px labels print at 9 pt. After printing, it redraws
// at screen width.
// Letter paper with 0.6 inch margins (css/print.css): 7.3 in at 96 px per inch.
export const PRINT_WIDTH = 700;

export function printWidth(boxWidth, mainWidth) {
  if (!boxWidth || !mainWidth) return 0;
  return Math.floor(PRINT_WIDTH * Math.min(1, boxWidth / mainWidth));
}

function eachChart(fn) {
  for (const el of charts) {
    if (!el.isConnected) {
      charts.delete(el);
      continue;
    }
    const rec = watched.get(el);
    if (rec) fn(el, rec);
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("beforeprint", () => {
    eachChart((el, rec) => {
      const main = el.closest("main") || document.body;
      const w = printWidth(el.clientWidth, main.clientWidth);
      if (!w) return;
      el.style.width = `${w}px`;
      rec.width = w;
      rec.redraw();
    });
  });
  window.addEventListener("afterprint", () => {
    eachChart((el, rec) => {
      if (!el.style.width) return;
      el.style.width = "";
      rec.width = Math.floor(el.clientWidth);
      rec.redraw();
    });
  });
}

const trim = (x) => String(Number(x.toFixed(1)));

// A count of people for an axis: "500", "1.5k", "50k", "1.2M", "\u221220k"
// (U+2212 minus sign).
export function countTick(v) {
  const size = Math.abs(v);
  const sign = v < 0 ? "\u2212" : "";
  if (size >= 1_000_000) return `${sign}${trim(size / 1_000_000)}M`;
  if (size >= 1000) return `${sign}${trim(size / 1000)}k`;
  return `${sign}${Math.round(size)}`;
}

// Width of a label in px, estimated from its length (12 px Plex Sans).
export function textWidth(text, px = 12) {
  return String(text).length * px * 0.56;
}

// Push labels apart so none overlap, keeping them inside [top, bottom].
export function spreadLabels(items, gap, top, bottom) {
  items.sort((a, b) => a.y - b.y);
  for (let i = 1; i < items.length; i += 1) {
    if (items[i].y - items[i - 1].y < gap) items[i].y = items[i - 1].y + gap;
  }
  const over = items.length ? items[items.length - 1].y - bottom : 0;
  if (over > 0) {
    for (const it of items) it.y -= over;
    for (let i = items.length - 2; i >= 0; i -= 1) {
      if (items[i + 1].y - items[i].y < gap) items[i].y = items[i + 1].y - gap;
    }
  }
  for (const it of items) it.y = Math.max(top, it.y);
  return items;
}

// The svg for a chart in `el`, made on first draw with the given groups.
// Returns {svg, first}.
export function chartSvg(el, cls, groups) {
  const d3 = globalThis.d3;
  let svg = d3.select(el).select("svg.chart");
  const first = svg.empty();
  if (first) {
    svg = d3.select(el).append("svg").attr("class", `chart ${cls}`).attr("aria-hidden", "true").attr("focusable", "false");
    const g = svg.append("g").attr("class", "plot");
    for (const name of groups) g.append("g").attr("class", name);
  }
  return { svg, first };
}
