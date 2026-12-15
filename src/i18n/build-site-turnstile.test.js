import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-build-turnstile-")), "app.db");
process.env.BL_SITE_DISABLE_REBUILD = "1";

const db = (await import("../db/database.js")).default;
const { buildSite } = await import("./build-site.js");

function setRawConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(key, value);
}

test("the contact page gets the widget key from the env, as the server checks it", () => {
  setRawConfig("turnstile_site_key", "0xPANEL");
  process.env.TURNSTILE_SITE_KEY = "0xENV";
  try {
    assert.equal(buildSite("es").turnstile_site_key, "0xENV");
  } finally {
    delete process.env.TURNSTILE_SITE_KEY;
  }
  assert.equal(buildSite("es").turnstile_site_key, "0xPANEL");
});
