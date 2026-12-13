// Flow lines: the curve and width for the lines that join a selected county
// to its top partner counties. Pure helpers, tested in tests/flows.test.mjs.
// map.js draws them.

const BOW = 0.2;
const MIN_PX = 1;
const MAX_PX = 6;

function round2(x) {
  const r = Math.round(x * 100) / 100;
  return r === 0 ? 0 : r;
}

// A quadratic curve from a to b, bowed to the left of the direction of travel
// by 20% of the straight length. A line from b to a bows to the other side,
// so an in-flow and an out-flow between the same two counties never overlap.
export function arcPath([x1, y1], [x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const cx = (x1 + x2) / 2 + BOW * dy;
  const cy = (y1 + y2) / 2 - BOW * dx;
  return `M${round2(x1)},${round2(y1)}Q${round2(cx)},${round2(cy)} ${round2(x2)},${round2(y2)}`;
}

// Line width in screen pixels for a number of workers: 1 px at 0, 6 px at
// maxWorkers, on a square root so area grows with workers. Values outside
// 0 to maxWorkers are held to 1 and 6. With no workers to scale by, every
// line is 1 px.
export function widthScale(maxWorkers) {
  const max = Number.isFinite(maxWorkers) && maxWorkers > 0 ? maxWorkers : 0;
  return (n) => {
    if (!max || !Number.isFinite(n) || n <= 0) return MIN_PX;
    const t = Math.sqrt(Math.min(n, max) / max);
    return MIN_PX + (MAX_PX - MIN_PX) * t;
  };
}

// One direction and year from a flows file ({in: {"<year>": [[fips,
// workers], ...]}, out: {...}}), or null when that year or direction is absent.
export function flowList(doc, direction, year) {
  if (!doc || (direction !== "in" && direction !== "out")) return null;
  const byYear = doc[direction];
  const list = byYear ? byYear[String(year)] : null;
  return Array.isArray(list) ? list : null;
}
