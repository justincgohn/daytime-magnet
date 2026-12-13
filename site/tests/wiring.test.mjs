// How main.js, map.js and detail.js talk to each other. These parts need a
// DOM, so the checks read the source. The live behavior is checked in
// a browser check (Task 11 report).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../js/${p}`, import.meta.url), "utf8");
const main = read("main.js");
const map = read("map.js");
const detail = read("detail.js");

test("Play tells the page through onPlay, not through the button's label", () => {
  assert.match(map, /opts\.onPlay\(true\)/);
  assert.match(map, /opts\.onPlay\(false\)/);
  assert.match(main, /onPlay\s*[:(]/);
  assert.doesNotMatch(main, /MutationObserver/);
  assert.doesNotMatch(main, /getAttribute\("aria-label"\)/);
});

test("the detail renders its own year button; no headline regex", () => {
  assert.doesNotMatch(main, /lastYearLink/);
  assert.match(detail, /ctx\.onYear/);
  assert.match(detail, /yearLink/);
});

test("push and replace build the address the same way", () => {
  const calls = [...main.matchAll(/history\.(pushState|replaceState)\(null, "", ([^)]*\)?)\)/g)];
  assert.ok(calls.length >= 3, `found ${calls.length} history calls`);
  for (const [, , arg] of calls) assert.match(arg, /^state\.urlFor\(location, /, arg);
});

test("signedPer100 has one home, in format.js", () => {
  for (const f of ["landing.js", "charts/rank.js", "detail.js"]) {
    assert.doesNotMatch(read(f), /function signedPer100/, f);
  }
  assert.match(read("format.js"), /export function signedPer100/);
});
