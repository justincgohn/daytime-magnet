// The public site names its author and no firm. The banned word is built from
// parts so this file does not hold it. Every text file under site/ is scanned
// except vendored code and the published data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = fileURLToPath(new URL("../", import.meta.url));
const BANNED = new RegExp(["Gohn", "Wood"].join(""), "i");
const SKIP = new Set(["vendor", "data"]);

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP.has(name)) files.push(...walk(path));
    } else files.push(path);
  }
  return files;
}

function isBinary(buf) {
  return buf.subarray(0, 4096).includes(0);
}

test("no file under site/ names the firm", () => {
  const files = walk(SITE);
  assert.ok(files.length > 20, `scanned only ${files.length} files`);
  for (const path of files) {
    const buf = readFileSync(path);
    if (isBinary(buf)) continue;
    assert.ok(!BANNED.test(buf.toString("utf8")), `${path} names the firm`);
  }
});

test("the pages credit the author", () => {
  for (const page of ["index.html", "methodology.html"]) {
    const html = readFileSync(join(SITE, page), "utf8");
    assert.ok(html.includes("Justin C Gohn CRE MAI"), page);
  }
});
