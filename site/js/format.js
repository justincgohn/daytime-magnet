// Number and date formatting for every page.
// Inputs are finite numbers. Callers decide what to show for missing values.

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

const LONG_DATE = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "long",
  day: "numeric",
  year: "numeric",
});

// Drop the sign from a value that rounds to zero, so -0.04 never shows as "-0".
function unsigned(text) {
  return /^-0(\.0+)?$/.test(text) ? text.slice(1) : text;
}

// Round half away from zero to a whole number.
function roundHalfAway(x) {
  const r = Math.sign(x) * Math.floor(Math.abs(x) + 0.5);
  return r === 0 ? 0 : r;
}

// A count of people for a sentence. It formats the size, so the sign is the
// caller's. 1,000,000 and up: "about 1.3 million", "about 41 million" (two
// significant figures, no trailing ".0"). 100 to 999,999: "about" and two
// significant figures with separators, "about 120,000", "about 4,400". Below
// 100: exact, "87". The size is read after rounding, so 999,999 gives
// "about 1 million". The text already says "about"; callers add no second one.
export function people(n) {
  const size = Math.abs(roundHalfAway(n));
  if (size < 100) return WHOLE.format(size);
  const digits = Math.floor(Math.log10(size)) + 1;
  const step = 10 ** (digits - 2);
  const rounded = roundHalfAway(size / step) * step;
  if (rounded >= 1_000_000) {
    const m = rounded / 1_000_000;
    const text = m < 10 ? (roundHalfAway(m * 10) / 10).toFixed(1).replace(/\.0$/, "") : String(roundHalfAway(m));
    return `about ${text} million`;
  }
  return `about ${WHOLE.format(rounded)}`;
}

// An exact whole number for a table, with separators and a sign: "+1,588",
// "\u22121,588" (U+2212), "0" with no sign.
export function count(n) {
  const r = roundHalfAway(n);
  if (r === 0) return "0";
  return `${r > 0 ? "+" : "\u2212"}${WHOLE.format(Math.abs(r))}`;
}

// Workday change per 100 residents: one decimal under 10 in absolute value,
// none at 10 and over, and no trailing ".0". per100(9.4) is "9.4",
// per100(9) is "9", per100(22.3) is "22".
export function per100(x) {
  const size = Math.abs(x);
  let text;
  if (size >= 10) {
    text = String(roundHalfAway(x));
  } else {
    const tenths = roundHalfAway(x * 10) / 10;
    text = tenths.toFixed(1).replace(/\.0$/, "");
  }
  return unsigned(text);
}

// Per 100 residents with its sign, for tables, figures and chart labels:
// "+22", "\u22124.4" (U+2212 minus), and "0" with no sign for a value that
// rounds to zero. The one exception to "inputs are finite numbers": a missing
// value gives "Not available", since every caller shows it that way.
export function signedPer100(x) {
  if (typeof x !== "number" || !Number.isFinite(x)) return "Not available";
  const text = per100(Math.abs(x));
  if (text === "0") return "0";
  return `${x < 0 ? "\u2212" : "+"}${text}`;
}

// A share in percent, whole number: pct(47.7) is "48%".
export function pct(x) {
  return `${unsigned(String(roundHalfAway(x)))}%`;
}

// An integer with its English ordinal suffix: ordinal(34) is "34th".
export function ordinal(n) {
  const lastTwo = Math.abs(n) % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  const suffix = { 1: "st", 2: "nd", 3: "rd" }[Math.abs(n) % 10] ?? "th";
  return `${n}${suffix}`;
}

// The sentence that names states left out of a year: "Excludes Alaska." or
// "Excludes Alaska and Michigan." Empty text when none are left out.
export function excludes(names) {
  if (!names || !names.length) return "";
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Excludes ${list}.`;
}

// An ISO date written out: longDate("2026-12-13") is "December 13, 2026".
export function longDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) throw new RangeError(`Expected YYYY-MM-DD, got ${iso}`);
  return LONG_DATE.format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))));
}
