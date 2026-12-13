// County search: an index of every county and its short names, and matching.
// Pure: no DOM. The combobox that uses it is in landing.js.
//
// Matching ignores case, accents and punctuation. A county matches when the
// query is found in its name, in "<name>, <state>", or in one of its aliases
// (aliases.json, for example "manhattan" for New York County). A match at the
// start of a field beats a match inside one. Then the larger population
// comes first (the latest year with a population), then the label A to Z.
// A county is listed once however many of its fields match.

// Lower case, no accents, every run of punctuation or space as one space.
export function normalize(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// "Travis County, TX".
export function labelFor(county) {
  if (!county) return "";
  return county.state ? `${county.name}, ${county.state}` : county.name;
}

function latest(values) {
  if (!Array.isArray(values)) return 0;
  for (let k = values.length - 1; k >= 0; k -= 1) {
    if (Number.isFinite(values[k])) return values[k];
  }
  return 0;
}

// counties: counties.json (or its `counties` object). aliases: {alias: fips}.
export function buildIndex(counties, aliases = {}) {
  const rows = counties && counties.counties ? counties.counties : counties || {};
  const extra = new Map();
  for (const [alias, fips] of Object.entries(aliases || {})) {
    if (!rows[fips]) continue;
    if (!extra.has(fips)) extra.set(fips, []);
    extra.get(fips).push(alias);
  }
  const entries = [];
  for (const [fips, c] of Object.entries(rows)) {
    if (!c || !c.name) continue;
    const label = labelFor(c);
    const texts = [c.name, label, ...(extra.get(fips) || [])];
    entries.push({
      fips,
      label,
      sortLabel: normalize(label),
      fields: [...new Set(texts.map(normalize).filter(Boolean))],
      pop: latest(c.pop),
    });
  }
  return { entries };
}

// 0 for a match at the start of a field, 1 for a match inside one, null for none.
function quality(entry, q) {
  let best = null;
  for (const f of entry.fields) {
    const at = f.indexOf(q);
    if (at === 0) return 0;
    if (at > 0) best = 1;
  }
  return best;
}

// Up to `limit` matches as [{fips, label}], best first.
export function find(index, query, limit = 10) {
  const q = normalize(query);
  if (!q || !index) return [];
  const hits = [];
  for (const e of index.entries) {
    const m = quality(e, q);
    if (m !== null) hits.push({ e, m });
  }
  hits.sort((a, b) => a.m - b.m || b.e.pop - a.e.pop || a.e.sortLabel.localeCompare(b.e.sortLabel));
  return hits.slice(0, limit).map(({ e }) => ({ fips: e.fips, label: e.label }));
}
