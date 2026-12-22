import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.BL_SITE_DISABLE_REBUILD = "1";
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-google-noindex-")), "app.db");

const db = (await import("../db/database.js")).default;
const { setConfig, setConfigI18n } = await import("../db/database.js");

const root = join(import.meta.dirname, "../..");

function seed() {
  db.prepare("DELETE FROM articles").run();
  db.prepare("DELETE FROM config").run();
  db.prepare("DELETE FROM config_i18n").run();
  const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
  put.run("site_url", "https://x.example");
  put.run("default_language", "de");
  put.run("site_languages", "de,es,en");
  put.run("page_index_title", "Start DE");
  // Spanish only translated so en is not live
  setConfigI18n("page_index_title", "es", "Inicio ES");
}

function insertArticle({ title, slug, content, lang, translation_of }) {
  db.prepare(
    "INSERT INTO articles (title, slug, content, excerpt, status, lang, translation_of, created_at) VALUES (?, ?, ?, ?, 'published', ?, ?, datetime('now'))",
  ).run(title, slug, content, "Excerpt " + title, lang || null, translation_of || null);
}

function build() {
  const out = mkdtempSync(join(tmpdir(), "bl-site-google-noindex-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
  return {
    out,
    read: (file) => readFileSync(join(out, file), "utf8"),
    exists: (file) => {
      try { readFileSync(join(out, file)); return true; } catch { return false; }
    },
  };
}

const hide = (slug) => db.prepare("UPDATE articles SET google_noindex = 1 WHERE slug = ?").run(slug);
const TAG = '<meta name="googlebot" content="noindex, follow">';

describe("a post hidden from Google", () => {
  test("keeps its page, blog entry and language switcher, and leaves the sitemap and hreflang", () => {
    seed();
    insertArticle({ title: "Steuern", slug: "steuern", content: "Inhalt", lang: null });
    const { id } = db.prepare("SELECT id FROM articles WHERE slug = 'steuern'").get();
    insertArticle({ title: "Impuestos", slug: "impuestos", content: "Texto", lang: "es", translation_of: id });
    insertArticle({ title: "Sichtbar", slug: "sichtbar", content: "Inhalt", lang: null });
    hide("steuern");
    hide("impuestos");
    const b = build();

    const hidden = b.read("blog/steuern.html");
    assert.ok(hidden.includes(TAG));
    assert.ok(!hidden.includes('rel="alternate" hreflang'));
    assert.ok(hidden.includes('href="/es/blog/impuestos"'), "the language switcher still links the translation");
    assert.ok(b.read("blog/index.html").includes("/blog/steuern"));
    assert.ok(!b.read("blog/sichtbar.html").includes(TAG));

    const sitemap = b.read("sitemap.xml");
    assert.ok(!sitemap.includes("steuern") && !sitemap.includes("impuestos"), sitemap);
    assert.ok(sitemap.includes("<loc>https://x.example/blog/sichtbar</loc>"));
  });

  test("works the same on a single-language site", () => {
    seed();
    db.prepare("DELETE FROM config WHERE key IN ('default_language', 'site_languages')").run();
    insertArticle({ title: "Oculto", slug: "oculto", content: "Texto", lang: null });
    insertArticle({ title: "Visible", slug: "visible", content: "Texto", lang: null });
    hide("oculto");
    const b = build();
    assert.ok(b.read("blog/oculto.html").includes(TAG));
    const sitemap = b.read("sitemap.xml");
    assert.ok(!sitemap.includes("oculto") && sitemap.includes("/blog/visible"), sitemap);
  });
});
