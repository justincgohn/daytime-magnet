// Rule-written sentences. Every number in a sentence comes from measure.js
// through format.js, so a sentence and the figures beside it always agree.
//
// Rules for the national lede:
//   Workers outside their county are written by format.people: "about" and
//   two significant figures at 100 and up, exact below 100. format.people
//   already writes "about"; no sentence adds a second one.
//   The share is measure.national's share, written as a whole percent:
//   "26% of all workers". It is left out when it is missing.
//   The county that gained the most people is named with its state, and its
//   gain is written by format.people. The sentence is left out when no
//   county gained.
//   When states have no data for the year, a last sentence names them:
//   "Excludes Alaska." or "Excludes Alaska and Michigan."
//   With no workers counted at all, the lede says the figures are not
//   available.

import * as format from "./format.js";

const isNum = (x) => typeof x === "number" && Number.isFinite(x);

// The national lede for one year.
// {outside, total, share, year, top: {name, change} | null, excluded: [names]}
export function nationalLede({ outside, total, share, year, top, excluded } = {}) {
  if (!isNum(total) || total <= 0 || !isNum(outside)) return `Figures for ${year} are not available.`;
  const ofAll = isNum(share) ? `, ${Math.round(share)}% of all workers,` : "";
  const parts = [
    `In ${year}, Census job records show ${format.people(outside)} U.S. workers${ofAll} working in a county other than the one they live in.`,
  ];
  if (top && top.name && isNum(top.change) && top.change > 0) {
    parts.push(`${top.name} gained the most: ${format.people(top.change)} people on a workday.`);
  }
  const tail = format.excludes(excluded);
  if (tail) parts.push(tail);
  return parts.join(" ");
}

// ---------- County detail ----------
//
// Rules for the county headline:
//   The class (measure.classOf on per 100 residents) picks the verb. Draw and
//   Strong draw "gained", Bedroom and Strong bedroom "lost", About even
//   "stayed about even".
//   People are written by format.people, which already says "about". Per 100
//   residents is written by format.per100 on its size, so the sentence never
//   shows a sign: "9 for every 100", "22 for every 100", "by 2 for every 100".
//   With figures missing, the headline says they are not available.
//
// Rules for the rank sentence:
//   pct is the share of other counties with a lower per 100 (measure.rank).
//   Ties count as not lower. It is rounded down, so "more than 92%" stays
//   true. 100 reads "the highest", 0 "the lowest", and above 0 but under 1
//   "near the bottom". The count of counties with data is always named.

const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

// "87 people", "about 120,000 people", "1 person".
function peopleNoun(n) {
  const text = format.people(n);
  return text === "1" ? "1 person" : `${text} people`;
}

// The headline for one county and year. {name, year, change, per100, cls}.
export function countyHeadline({ name, year, change, per100, cls } = {}) {
  if (!isNum(change) || !isNum(per100) || !isNum(cls)) return notAvailable({ name, year });
  const per = format.per100(Math.abs(per100));
  const when = `On a workday in ${year}, ${name}`;
  if (cls >= 3) return `${when} gained ${peopleNoun(change)} from commuting, ${per} for every 100 residents.`;
  if (cls <= 1) return `${when} lost ${peopleNoun(change)} from commuting, ${per} for every 100 residents.`;
  return `${when} stayed about even: commuting changed its population by ${per} for every 100 residents.`;
}

// Where the county stands among counties with data. {pct, of}.
export function rankSentence({ pct, of } = {}) {
  if (!isNum(pct) || !isNum(of) || of < 2) return "";
  const group = `the ${COUNT.format(of)} counties with data`;
  if (pct >= 100) return `That is the highest of ${group}.`;
  if (pct <= 0) return `That is the lowest of ${group}.`;
  const whole = Math.floor(pct);
  if (whole < 1) return `That is near the bottom of ${group}.`;
  return `That is more than ${whole}% of ${group}.`;
}

// A county with no figures for the year. last: the latest earlier year with
// figures; first: the earliest later year, used when there is no earlier one.
export function notAvailable(opts = {}) {
  const p = notAvailableParts(opts);
  return p.year === null ? p.before : `${p.before}${p.year}${p.after}`;
}

// The same sentence split around the year it points to, so the page can make
// that year a button: {before, year, after}. year is null when there is no
// year to point to, and then before holds the whole sentence.
export function notAvailableParts({ name, year, last, first } = {}) {
  const head = `Figures for ${name} are not available for ${year}.`;
  if (isNum(last)) return { before: `${head} The last year with figures is `, year: last, after: "." };
  if (isNum(first)) return { before: `${head} The first year with figures is `, year: first, after: "." };
  return { before: head, year: null, after: "" };
}

// The note for a county that sent at least 2% of its out-commuters to a
// state that has no LODES files in the year shown. states: names of the
// states with no files that year. share (0 to 1): the share who worked in
// shareStates (default: states) in the reference years. when: the words that
// name those years, "In the last years with data" by default.
export function missingStateNote({ name, year, share, states, shareStates, when = "In the last years with data" } = {}) {
  if (!states || !states.length || !isNum(share)) return "";
  const orList = (xs) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
  const one = states.length === 1;
  const why = one ? `${states[0]} has no LODES data that year` : "neither state has LODES data that year";
  const counted = shareStates && shareStates.length ? shareStates : states;
  return (
    `Commutes between ${name} and ${orList(states)} are left out for ${year}, because ${why}. ` +
    `${when}, ${format.pct(share * 100)} of its residents who worked outside the county worked in ${orList(counted)}.`
  );
}

// "gained about 130,000 people", "lost 87 people".
function moved(change, noun = true) {
  const verb = change < 0 ? "lost" : "gained";
  return noun ? `${verb} ${peopleNoun(change)}` : `${verb} ${format.people(change)}`;
}

// Title of the commuting-over-time chart. first and last: {year, change} for
// the first and last years with figures.
export function historyTitle({ name, first, last } = {}) {
  if (!first || !last || !isNum(first.change) || !isNum(last.change)) return `Commuting figures for ${name} are not available.`;
  if (first.year === last.year) return `${name} ${moved(first.change)} on a workday in ${first.year}, the only year with figures.`;
  const sameWay = (first.change < 0) === (last.change < 0);
  const second = sameWay ? format.people(last.change) : moved(last.change, false);
  return `${name} ${moved(first.change)} on a workday in ${first.year} and ${second} in ${last.year}.`;
}

// The small-number note, for a county under 10,000 residents.
// When the figure per 100 residents is over 100 in size, a second sentence
// says why it is so large.
export function smallNote({ name, pop, per100 } = {}) {
  if (!isNum(pop) || pop >= 10_000) return "";
  const base = `${name} has fewer than 10,000 residents. With numbers this small, the noise the Census Bureau adds to LODES can move its figures a lot.`;
  if (isNum(per100) && Math.abs(per100) > 100) return `${base} With so few residents, a few hundred commuters move this figure a long way.`;
  return base;
}
