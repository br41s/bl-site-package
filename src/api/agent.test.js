import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-agent-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-agent-manifest";
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const agentRouter = (await import("./agent.js")).default;

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

// Direct writes: setConfig() schedules a rebuild.
function setRawConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(key, value);
}

function clearConfig(...keys) {
  for (const key of keys) db.prepare("DELETE FROM config WHERE key = ?").run(key);
}

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use("/api/agent", agentRouter);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
});

async function manifest(token = TOKEN) {
  const res = await fetch(`${baseUrl}/api/agent/v1/manifest`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, body: await res.json() };
}

test("the manifest needs a panel token", async () => {
  const { status } = await manifest(null);
  assert.equal(status, 401);
});

test("a plain single-language site without a catalogue", async () => {
  clearConfig("site_languages", "default_language", "page_servicios_title", "page_quienes_title");
  setRawConfig("site_url", "https://example.test/");
  const { status, body } = await manifest();
  assert.equal(status, 200);
  assert.equal(body.contract, "1");
  assert.equal(body.platform, "bl-site");
  assert.match(body.version, /^\d+\.\d+\.\d+$/);
  assert.equal(body.site_url, "https://example.test");
  assert.deepEqual(body.languages, { default: "es", live: ["es"] });
  assert.equal(body.capabilities.revisions, "native");
  assert.equal(body.capabilities.page_revisions, "native");
  assert.equal(body.capabilities.conditional_write, true);
  assert.equal(body.capabilities.products, "none");
  assert.equal(body.capabilities.buy_buttons, "none");
  assert.equal(body.capabilities.translations, "none");
  assert.deepEqual(body.capabilities.publish_modes, ["live", "draft"]);
  assert.equal(body.capabilities.panel_password_change, true);
  assert.equal(body.routes.products, null);
  const pages = Object.fromEntries(body.pages.map((p) => [p.key, p.configured]));
  assert.deepEqual(pages, { index: true, quienes: false, servicios: false, contacto: false });
});

test("a configured page is reported as linkable", async () => {
  setRawConfig("page_servicios_title", "Servicios");
  const { body } = await manifest();
  const servicios = body.pages.find((p) => p.key === "servicios");
  assert.deepEqual(servicios, { key: "servicios", route: "/servicios", configured: true });
  clearConfig("page_servicios_title");
});

test("an extra language is live only once its home title is translated", async () => {
  setRawConfig("site_languages", "es,en");
  let { body } = await manifest();
  assert.deepEqual(body.languages.live, ["es"]);
  assert.equal(body.capabilities.translations, "none");

  db.prepare("INSERT OR REPLACE INTO config_i18n (key, lang, value) VALUES (?, ?, ?)").run(
    "page_index_title",
    "en",
    "Home",
  );
  ({ body } = await manifest());
  assert.deepEqual(body.languages.live, ["es", "en"]);
  assert.equal(body.capabilities.translations, "site");
  clearConfig("site_languages");
});

test("a catalogue turns on products and build-time buy buttons", async () => {
  const cols = db.prepare("PRAGMA table_info(products)").all();
  const required = cols.filter((c) => c.notnull && c.dflt_value === null && !c.pk).map((c) => c.name);
  const values = { sku: "T-1", name: "Producto", slug: "t-1-producto", active: 1, feed_active: 1 };
  for (const name of required) if (!(name in values)) values[name] = name.endsWith("_cents") ? 0 : "x";
  const names = Object.keys(values).filter((n) => cols.some((c) => c.name === n));
  db.prepare(
    `INSERT INTO products (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
  ).run(...names.map((n) => values[n]));

  const { body } = await manifest();
  assert.equal(body.capabilities.products, "r");
  assert.equal(body.capabilities.buy_buttons, "build");
  assert.equal(body.routes.products, "/productos/");
});
