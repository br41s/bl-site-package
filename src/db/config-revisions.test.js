import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-config-rev-")), "app.db");
process.env.BL_SITE_DISABLE_REBUILD = "1";

const { default: db, setConfig, setConfigI18n, CONFIG_REVISIONS_PER_KEY } = await import("./database.js");

after(() => db.close());

const revisions = (key) =>
  db.prepare("SELECT lang, value, author, batch FROM config_revisions WHERE key = ? ORDER BY id").all(key);

test("a content write keeps the value it replaced, with its author", () => {
  setConfig("page_quienes_desc", "Primero");
  setConfig("page_quienes_desc", "Segundo", { author: "agente", batch: "chat-1" });
  assert.deepEqual(revisions("page_quienes_desc"), [
    { lang: "", value: null, author: null, batch: null },
    { lang: "", value: "Primero", author: "agente", batch: "chat-1" },
  ]);
});

test("writing the same value again keeps no revision", () => {
  setConfig("page_contacto_desc", "Igual");
  const n = revisions("page_contacto_desc").length;
  setConfig("page_contacto_desc", "Igual");
  assert.equal(revisions("page_contacto_desc").length, n);
});

test("settings and secrets are never versioned", () => {
  setConfig("smtp_pass", "uno");
  setConfig("smtp_pass", "dos");
  setConfig("accent_color", "#112233");
  assert.equal(revisions("smtp_pass").length, 0);
  assert.equal(revisions("accent_color").length, 0);
});

test("translations are versioned per language", () => {
  setConfigI18n("page_index_title", "de", "Hallo");
  setConfigI18n("page_index_title", "de", "Willkommen", { author: "translation" });
  assert.deepEqual(
    revisions("page_index_title").filter((r) => r.lang === "de").map((r) => r.value),
    [null, "Hallo"],
  );
});

test("only the newest revisions of a key are kept", () => {
  for (let i = 0; i < CONFIG_REVISIONS_PER_KEY + 10; i++) setConfig("page_blog_subtitle", `v${i}`);
  const rows = revisions("page_blog_subtitle");
  assert.equal(rows.length, CONFIG_REVISIONS_PER_KEY);
  assert.equal(rows.at(-1).value, `v${CONFIG_REVISIONS_PER_KEY + 8}`);
});
