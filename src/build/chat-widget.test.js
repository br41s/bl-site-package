// The AI assistant's web-chat widget as a panel setting (src/chat-widget.js):
// env wins over the panel, the widget is in every public page when both keys
// are set and in none when either is empty, and a database written by an
// older release keeps its widget under the new key names. The pages are
// checked through a real build, as in src/build/legal-card-payments.test.js.
//
// Lives in src/ and NOT next to the files it covers: see the guard in
// src/build/no-tests-in-site.test.js.

import { test, describe, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";

process.env.BL_SITE_DISABLE_REBUILD = "1";
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-chat-widget-")), "app.db");
delete process.env.CHAT_WIDGET_BASE_URL;
delete process.env.CHAT_WIDGET_WEBSITE_TOKEN;

// A database as an older release left it: the widget under its old key names.
{
  const old = new Database(process.env.DB_PATH);
  old.exec("CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')))");
  old.prepare("INSERT INTO config (key, value) VALUES (?, ?)").run("chat_widget_url", "https://old-chat.example.com");
  old.prepare("INSERT INTO config (key, value) VALUES (?, ?)").run("chat_widget_token", "OldToken1234567890");
  old.close();
}

const db = (await import("../db/database.js")).default;
const { getChatWidgetSettings, isChatWidgetConfigured } = await import("../chat-widget.js");
const root = join(import.meta.dirname, "../..");

const URL_ = "https://chat.example.com";
const TOKEN = "nhSoM4giGmmMeVZgqPY9CgFb";

function setConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(key, value);
}

function build(env = {}) {
  const out = mkdtempSync(join(tmpdir(), "bl-site-chat-widget-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
  return (file) => readFileSync(join(out, file), "utf8");
}

const PAGES = ["index.html", "contacto.html", "privacidad.html"];
const widgetIn = (html, token) => html.includes(`websiteToken: "${token}"`) && html.includes("/packs/js/sdk.js");

test("a database from an older release keeps its widget under the new names", () => {
  assert.deepEqual(getChatWidgetSettings(), { baseUrl: "https://old-chat.example.com", websiteToken: "OldToken1234567890" });
  // The old rows stay, so rolling back to an older release still finds them.
  assert.equal(db.prepare("SELECT value FROM config WHERE key = 'chat_widget_url'").get().value, "https://old-chat.example.com");
});

describe("getChatWidgetSettings", () => {
  beforeEach(() => {
    setConfig("chat_widget_base_url", URL_);
    setConfig("chat_widget_website_token", TOKEN);
  });
  afterEach(() => {
    delete process.env.CHAT_WIDGET_BASE_URL;
    delete process.env.CHAT_WIDGET_WEBSITE_TOKEN;
  });

  test("reads the panel's values when no env var is set", () => {
    assert.deepEqual(getChatWidgetSettings(), { baseUrl: URL_, websiteToken: TOKEN });
    assert.equal(isChatWidgetConfigured(), true);
  });

  test("an env var wins over the panel, key by key", () => {
    process.env.CHAT_WIDGET_WEBSITE_TOKEN = "EnvToken1234567890";
    assert.deepEqual(getChatWidgetSettings(), { baseUrl: URL_, websiteToken: "EnvToken1234567890" });
    process.env.CHAT_WIDGET_BASE_URL = "https://env-chat.example.com";
    assert.equal(getChatWidgetSettings().baseUrl, "https://env-chat.example.com");
  });

  test("a malformed env var is ignored instead of reaching the page or the CSP", () => {
    process.env.CHAT_WIDGET_BASE_URL = "https://evil.example.com; script-src *";
    process.env.CHAT_WIDGET_WEBSITE_TOKEN = "<script>";
    assert.deepEqual(getChatWidgetSettings(), { baseUrl: URL_, websiteToken: TOKEN });
  });

  test("either value empty means no widget", () => {
    setConfig("chat_widget_website_token", "");
    assert.equal(isChatWidgetConfigured(), false);
  });
});

describe("the built site", () => {
  before(() => {
    db.exec("DELETE FROM config;");
    setConfig("company_name", "Taller Test");
    setConfig("site_url", "https://taller.example.com");
  });

  test("carries the widget on every public page when both keys are set", () => {
    setConfig("chat_widget_base_url", URL_);
    setConfig("chat_widget_website_token", TOKEN);
    const read = build();
    for (const page of PAGES) assert.ok(widgetIn(read(page), TOKEN), page);
    assert.match(read("cookies.html"), /cw_conversation/);
  });

  test("carries no widget once either key is cleared", () => {
    setConfig("chat_widget_base_url", URL_);
    setConfig("chat_widget_website_token", "");
    let read = build();
    for (const page of PAGES) assert.doesNotMatch(read(page), /chatwootSDK|packs\/js\/sdk\.js/, page);
    assert.doesNotMatch(read("cookies.html"), /cw_conversation/);

    setConfig("chat_widget_base_url", "");
    setConfig("chat_widget_website_token", TOKEN);
    read = build();
    assert.doesNotMatch(read("index.html"), /chatwootSDK/);
  });

  test("has one floating contact button: the chat, or WhatsApp without it", () => {
    setConfig("whatsapp_number", "34600000000");
    setConfig("chat_widget_base_url", URL_);
    const links = (html) => html.match(/<a [^>]*href="https:\/\/wa\.me\/34600000000\?text=[^"]+"[^>]*>/g) ?? [];
    for (const layout of ["clasico", "calida", "despacho", "editorial", "studio"]) {
      setConfig("site_style", layout);
      setConfig("chat_widget_website_token", TOKEN);
      let html = build()("contacto.html");
      assert.ok(html.includes('launcherTitle: "Chatea con nosotros"'), layout);
      assert.doesNotMatch(html, /class="whatsapp-float"/, layout);
      assert.equal(links(html).length, 1, `${layout}: WhatsApp stays in the footer`);
      assert.ok(html.indexOf("wa.me/") > html.indexOf("<footer"), layout);

      setConfig("chat_widget_website_token", "");
      html = build()("contacto.html");
      assert.equal(links(html).length, 1, layout);
      assert.match(html, /class="whatsapp-float"/, layout);
    }
    db.exec("DELETE FROM config WHERE key IN ('site_style', 'whatsapp_number')");
  });

  test("renders the env values over the panel's", () => {
    setConfig("chat_widget_base_url", URL_);
    setConfig("chat_widget_website_token", TOKEN);
    const read = build({ CHAT_WIDGET_WEBSITE_TOKEN: "EnvToken1234567890" });
    assert.ok(widgetIn(read("index.html"), "EnvToken1234567890"));
    assert.doesNotMatch(read("index.html"), new RegExp(TOKEN));
  });
});
