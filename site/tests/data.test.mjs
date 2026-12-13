import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as data from "../js/data.js";

const root = new URL("../", import.meta.url);

function stubFetch() {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    try {
      const body = readFileSync(new URL(url, root), "utf8");
      return { ok: true, status: 200, json: async () => JSON.parse(body) };
    } catch {
      return { ok: false, status: 404, json: async () => ({}) };
    }
  };
  return calls;
}

test("loadCore returns meta, counties and aliases, once", async () => {
  const calls = stubFetch();
  const core = await data.loadCore();
  assert.equal(core.meta.years.length, core.counties.years.length);
  assert.ok(core.counties.counties["48453"]);
  assert.ok(core.aliases.manhattan);
  const again = await data.loadCore();
  assert.equal(again, core);
  assert.equal(calls.length, 3);
});

test("loadFlows is cached per county and a failure is not cached", async () => {
  const calls = stubFetch();
  const a = await data.loadFlows("48453");
  const b = await data.loadFlows("48453");
  assert.equal(a, b);
  assert.deepEqual(Object.keys(a).sort(), ["in", "out"]);
  assert.equal(calls.filter((c) => c.includes("flows/48453")).length, 1);
  await assert.rejects(() => data.loadFlows("00000"));
  await assert.rejects(() => data.loadFlows("00000"));
  assert.equal(calls.filter((c) => c.includes("flows/00000")).length, 2);
  await assert.rejects(() => data.loadFlows("../meta"));
});
