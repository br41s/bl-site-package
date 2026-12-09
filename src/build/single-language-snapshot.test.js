// A client who has not switched a feature on must get the same pages after a
// release as before it. This builds a deploy shaped like Shoroban's (one
// language, the original look, catalogue, B2B, blog: see
// fixtures/shoroban-like.js) and compares every built file with a snapshot of
// the same build taken before the change. A new file is a new URL, a missing
// one a lost URL, a changed hash a changed page: all three fail.
//
// When a change is MEANT to alter these pages, rebuild the snapshot and say so
// in the PR:  UPDATE_SNAPSHOT=1 node --test src/build/single-language-snapshot.test.js
//
// Two normalisations: the current year (the footer's ©), so the test does not
// fail every 1 January, and the sitemap's line order (see hashes()).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { seedShorobanLike } from "./fixtures/shoroban-like.js";

process.env.BL_SITE_DISABLE_REBUILD = "1";
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-snapshot-")), "app.db");
// The build must not depend on the machine running it.
delete process.env.SITE_URL;
delete process.env.STAGING;
delete process.env.MONEI_API_KEY;

const db = (await import("../db/database.js")).default;
const root = join(import.meta.dirname, "../..");
const SNAPSHOT = join(import.meta.dirname, "fixtures/single-language-snapshot.json");

// Built pages and the files generated from templates; copied assets (CSS, JS,
// fonts) are not pages and change with every restyle on purpose.
const PAGE = /\.(html|xml|txt)$/;

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (PAGE.test(name)) out.push(p);
  }
  return out;
}

function hashes(dir) {
  const year = String(new Date().getFullYear());
  const result = {};
  for (const file of walk(dir).sort()) {
    let body = readFileSync(file, "utf8").replaceAll(year, "{{YEAR}}");
    // collections.all is ordered by each source file's creation time (to the
    // millisecond), so the sitemap's order depends on the checkout, not the
    // code: two clones of the same commit list the same URLs in another order.
    if (relative(dir, file) === "sitemap.xml") body = body.split("\n").sort().join("\n");
    result[relative(dir, file)] = createHash("sha256").update(body).digest("hex");
  }
  return result;
}

test("a single-language deploy with no new option builds the same pages as before", () => {
  seedShorobanLike(db);
  const out = mkdtempSync(join(tmpdir(), "bl-site-snapshot-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
  const actual = hashes(out);

  if (process.env.UPDATE_SNAPSHOT === "1") {
    writeFileSync(SNAPSHOT, JSON.stringify(actual, null, 2) + "\n");
    return;
  }
  const expected = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  const added = Object.keys(actual).filter((f) => !(f in expected));
  const removed = Object.keys(expected).filter((f) => !(f in actual));
  const changed = Object.keys(actual).filter((f) => f in expected && actual[f] !== expected[f]);
  assert.deepEqual(
    { added, removed, changed },
    { added: [], removed: [], changed: [] },
    `the build of ${out} differs from the snapshot`,
  );
});
