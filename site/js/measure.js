// The measure: how much a county's population changes on a workday.
//
// Mirrors pipeline/dm/measure.py. Both are tested against
// shared/measure-cases.json, so a change to one formula must change both.
//
// For a county and year:
//   j     jobs in the county
//   r     working residents of the county
//   i     workers who live and work in the county
//   cin   commute in, j - i
//   cout  commute out, r - i
//   change         cin - cout
//   per100         change / population(July 1) x 100
//   jobs_per_res   j / r
//   outside_share  (r - i) / r x 100, in percent (the second map view)
//
// null means not available. No function here returns NaN, Infinity or
// undefined. The class cuts are never written in this file: callers pass
// meta.classes ({change: [...], outside: [...]}).

export const CLASS_LABELS = ["Strong bedroom", "Bedroom", "About even", "Draw", "Strong draw"];

// Small-number note: population under SMALL_POP.
export const SMALL_POP = 10_000;

function missing(x) {
  return x === null || x === undefined || Number.isNaN(x);
}

// Change class 0 to 4 (CLASS_LABELS) for workday change per 100 residents.
// About even is the closed band [c2, c3]. Bedroom is [c1, c2), Draw is
// (c3, c4]. Strong bedroom is below c1, Strong draw above c4. A value on a
// cut goes to the class nearer zero.
export function classOf(x, cuts) {
  if (missing(x)) return null;
  const [c1, c2, c3, c4] = cuts;
  if (x < c1) return 0;
  if (x < c2) return 1;
  if (x <= c3) return 2;
  if (x <= c4) return 3;
  return 4;
}

// Outside class 0 to 4: the count of breaks the share is above. A value on a
// break goes to the lower class, as in Python (`share > b`).
export function outsideClassOf(share, breaks) {
  if (missing(share)) return null;
  return breaks.reduce((k, b) => (share > b ? k + 1 : k), 0);
}

// Every figure the site derives from one county year's (j, r, i, pop).
// `classes` is meta.classes. Without it the two classes are null.
export function derive(j, r, i, pop, classes) {
  const known = !missing(j) && !missing(r) && !missing(i);
  const cin = known ? j - i : null;
  const cout = known ? r - i : null;
  const change = known ? cin - cout : null;
  // A population of 0 counts as not available, as in Python's `known and pop`.
  const per100 = known && !missing(pop) && pop ? (change / pop) * 100 : null;
  const jobsPerRes = known && r ? j / r : null;
  const outsideShare = known && r ? ((r - i) / r) * 100 : null;
  return {
    cin,
    cout,
    change,
    per100,
    jobs_per_res: jobsPerRes,
    outside_share: outsideShare,
    cls: classes && classes.change ? classOf(per100, classes.change) : null,
    outside_cls: classes && classes.outside ? outsideClassOf(outsideShare, classes.outside) : null,
  };
}

// True when the small-number note applies: population under SMALL_POP.
export function isSmall(pop) {
  if (missing(pop)) return null;
  return pop < SMALL_POP;
}

// Where one county stands among others. `values` maps key to a number or null
// (an object or a Map). Rank 1 is the highest value; ties share a rank. pct is
// the share of the other counties with a lower value, 0 to 100, or null when
// the county is alone. Counties with null are left out. Returns null when the
// county itself has no value.
export function rank(key, values) {
  const entries = values instanceof Map ? [...values.entries()] : Object.entries(values);
  const mine = values instanceof Map ? values.get(key) : values[key];
  if (missing(mine)) return null;
  let of = 0;
  let above = 0;
  let below = 0;
  for (const [, v] of entries) {
    if (missing(v)) continue;
    of += 1;
    if (v > mine) above += 1;
    else if (v < mine) below += 1;
  }
  return { rank: above + 1, of, pct: of > 1 ? (below / (of - 1)) * 100 : null };
}

export const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee",
  TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

// The national lede figures for one year. `counties` is counties.json's
// `counties` object (or the whole document). `yearIndex` indexes its arrays.
// Sums run over counties with data that year. total = sum of working
// residents. outside = sum of (residents - internal). share = outside /
// total x 100, null when total is 0; the lede writes it as a whole percent.
// oneIn = round(total / outside), null when nobody works outside; kept for
// older callers, the lede no longer uses it. excluded = names of states where
// no county has data that year.
export function national(counties, yearIndex) {
  const rows = counties && counties.counties ? counties.counties : counties;
  let total = 0;
  let outside = 0;
  const states = new Map();
  for (const c of Object.values(rows || {})) {
    const r = c.r ? c.r[yearIndex] : null;
    const i = c.i ? c.i[yearIndex] : null;
    const has = !missing(r) && !missing(i);
    const s = states.get(c.state) || { any: false };
    if (has) {
      s.any = true;
      total += r;
      outside += r - i;
    }
    states.set(c.state, s);
  }
  const excluded = [...states.entries()]
    .filter(([, s]) => !s.any)
    .map(([abbr]) => STATE_NAMES[abbr] || abbr)
    .sort();
  return {
    outside,
    total,
    share: total > 0 ? (outside / total) * 100 : null,
    oneIn: outside > 0 ? Math.round(total / outside) : null,
    excluded,
  };
}

// The index of `year` in `years`, or -1.
export function yearIndex(years, year) {
  return years.indexOf(year);
}

// The name of the state with this two-digit code, from a county in it:
// stateName(rows, "25") is "Massachusetts". rows: FIPS -> county.
export function stateName(rows, code) {
  const any = Object.entries(rows || {}).find(([fips]) => fips.startsWith(code));
  const abbr = any ? any[1].state : null;
  return STATE_NAMES[abbr] || abbr || code;
}

// Names of the states with no LODES files in `year`, from meta.missing, sorted.
export function missingNames(rows, meta, year) {
  return Object.entries((meta && meta.missing) || {})
    .filter(([, ys]) => ys.includes(year))
    .map(([code]) => stateName(rows, code))
    .sort();
}
