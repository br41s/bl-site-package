// The customer guide exists in Spanish (INSTRUCCIONES-CLIENTE.md) and English (USER-GUIDE.md).
// Both are published as PDFs on biglobster.top (br41s/biglobster, .github/workflows/user-guides.yml
// regenerates them from main). They must say the same things, so they must have the same shape:
// the same headings at the same levels, the same tables, lists and steps, in the same order.
// A section added to one and not the other fails here; scripts/check-user-guides.mjs also fails a
// PR that edits one file without the other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

// One token per structural line: heading level, table row, list item, numbered step, rule.
export function shape(markdown) {
  const out = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    if (fenced) continue;
    const t = line.trimStart();
    const indent = line.length - t.length;
    if (/^#{1,6} /.test(t)) out.push(t.match(/^#+/)[0]);
    else if (t.startsWith("|")) out.push("|".repeat((t.match(/\|/g) || []).length));
    else if (/^[-*] /.test(t)) out.push(`${indent}-`);
    else if (/^\d+\. /.test(t)) out.push(`${indent}${t.match(/^\d+/)[0]}.`);
    else if (t === "---") out.push("---");
  }
  return out;
}

test("the English guide has the same structure as the Spanish one", () => {
  const es = shape(read("INSTRUCCIONES-CLIENTE.md"));
  const en = shape(read("USER-GUIDE.md"));
  assert.ok(es.length > 50, "the Spanish guide was read");
  assert.deepEqual(en, es);
});

test("shape() sees headings, tables, lists and steps", () => {
  assert.deepEqual(shape("# A\ntext\n## B\n| a | b |\n- x\n  - y\n1. z\n---\n```\n# not\n```"),
    ["#", "##", "|||", "0-", "2-", "01.", "---"]);
});

test("a PR that edits one guide must edit the other", async () => {
  const { verdict } = await import("./check-user-guides.mjs");
  assert.equal(verdict(["src/server.js"]), null);
  assert.equal(verdict(["INSTRUCCIONES-CLIENTE.md", "USER-GUIDE.md"]), null);
  assert.match(verdict(["INSTRUCCIONES-CLIENTE.md"]), /USER-GUIDE\.md no/);
  assert.match(verdict(["USER-GUIDE.md", "README.md"]), /INSTRUCCIONES-CLIENTE\.md no/);
  assert.equal(verdict(["USER-GUIDE.md"], ["INSTRUCCIONES-CLIENTE.md"]), null, "the PR that adds a guide");
});
