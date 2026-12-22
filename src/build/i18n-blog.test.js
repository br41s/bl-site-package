import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.BL_SITE_DISABLE_REBUILD = "1";
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-i18n-blog-")), "app.db");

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
  const out = mkdtempSync(join(tmpdir(), "bl-site-i18n-blog-out-"));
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

describe("i18n blog", () => {
  test("multi-language blog behavior per spec", () => {
    seed();
    // A: lang NULL, de, slug "steuern" (original)
    insertArticle({ title: "Steuern A", slug: "steuern", content: "Inhalt A", lang: null });
    // get A id
    const a = db.prepare("SELECT id FROM articles WHERE slug = 'steuern'").get();
    // B: es, translation_of A
    insertArticle({ title: "Impuestos B", slug: "impuestos", content: "Contenido B", lang: "es", translation_of: a.id });
    // C: en, translation_of A
    insertArticle({ title: "Taxes C", slug: "taxes", content: "Content C", lang: "en", translation_of: a.id });
    // D: lang NULL, slug "nie"
    insertArticle({ title: "Nie D", slug: "nie", content: "Inhalt D", lang: null });
    // 12 more de posts to force a page 2
    for (let i = 1; i <= 12; i++) {
      insertArticle({ title: `De post ${i}`, slug: `de-post-${i}`, content: `Inhalt ${i}`, lang: null });
    }
    // The CTA button links a fixed page by its Spanish path, as the agents wrote it (s-iwo6rc).
    // The German one as Site Launch stores it: an absolute URL on the site's own host.
    db.prepare("UPDATE articles SET cta_url = 'https://x.example/contacto' WHERE slug = 'steuern'").run();
    db.prepare("UPDATE articles SET cta_url = '/contacto' WHERE slug = 'impuestos'").run();
    const b = build();

    assert.equal(b.exists("blog/steuern.html"), true);
    // German original and Spanish translation (whose contact page is not built) both go to /kontakt.
    for (const file of ["blog/steuern.html", "es/blog/impuestos.html"]) {
      const html = b.read(file);
      assert.ok(html.includes('<a href="/kontakt" class="site-btn site-post-cta"'), file);
      assert.ok(!html.includes('href="/contacto"'), file);
      assert.ok(!html.includes("x.example/contacto"), file);
    }
    assert.equal(b.exists("es/blog/impuestos.html"), true);
    assert.equal(b.exists("en/blog/taxes.html"), false);

    const steuern = b.read("blog/steuern.html");
    // steuern has hreflang de + es + x-default (absolute) and no "en"
    assert.ok(steuern.includes('hreflang="de"'), steuern);
    assert.ok(steuern.includes('hreflang="es"'), steuern);
    assert.ok(steuern.includes('hreflang="x-default"'), steuern);
    assert.ok(steuern.includes("https://x.example"), steuern);
    assert.ok(!steuern.includes('hreflang="en"'), steuern);

    const impuestos = b.read("es/blog/impuestos.html");
    assert.ok(impuestos.includes('rel="canonical" href="https://x.example/es/blog/impuestos"'), impuestos);

    const nie = b.read("blog/nie.html");
    // nie.html has no alternates (the language switcher's links carry hreflang too)
    assert.ok(!nie.includes('rel="alternate" hreflang'), nie);

    const blogIndex = b.read("blog/index.html");
    assert.ok(!blogIndex.includes("impuestos"), blogIndex);

    const esBlogIndex = b.read("es/blog/index.html");
    assert.ok(esBlogIndex.includes("impuestos"), esBlogIndex);
    assert.ok(esBlogIndex.includes('<html lang="es"'), esBlogIndex.slice(0, 200));

    assert.equal(b.exists("blog/2/index.html"), true);
    const blog2 = b.read("blog/2/index.html");
    assert.ok(blog2.includes('href="/blog/"') || blog2.includes('href="/blog/" class'), blog2);
    // Check pager links to "/blog/" (previous from page 2 goes to /blog/)
    assert.ok(blog2.includes('href="/blog/"'), blog2);
    assert.equal(b.exists("es/blog/2/index.html"), false);

    // related posts on impuestos contain no de post: check that related links don't point to de-only posts like steuern/nie except same lang
    // We can check: in impuestos.html, related section should only link to es posts (none exist except maybe none) — but easier check: no link to /blog/steuern or /blog/nie
    // (the language switcher does link /blog/steuern: it is this post's German version)
    const related = impuestos.split('class="site-related-posts"')[1] || "";
    assert.ok(!related.includes('href="/blog/'), related);
    assert.ok(impuestos.includes('<a href="/blog/steuern" hreflang="de"'), impuestos);

    // BlogPosting JSON-LD of impuestos has url https://x.example/es/blog/impuestos and inLanguage "es"
    const ldMatch = impuestos.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, "no JSON-LD script found");
    const ldText = ldMatch[1];
    // There may be multiple JSON-LD blocks; find BlogPosting
    const blocks = [...impuestos.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]);
    const blogPosting = blocks.map(t => { try { return JSON.parse(t); } catch { return null; } }).find(j => j && j["@type"] === "BlogPosting");
    assert.ok(blogPosting, "no BlogPosting JSON-LD");
    assert.equal(blogPosting.url, "https://x.example/es/blog/impuestos");
    assert.equal(blogPosting.inLanguage, "es");

    // sitemap.xml has xhtml:link entries for steuern
    const sitemap = b.read("sitemap.xml");
    assert.ok(sitemap.includes("xhtml:link"), sitemap);
    assert.ok(sitemap.includes("steuern"), sitemap);
  });

  test("single-language case: no language config, 12 posts -> specific blog links and no hreflang/inLanguage", () => {
    // Reset to single language
    db.prepare("DELETE FROM articles").run();
    db.prepare("DELETE FROM config").run();
    db.prepare("DELETE FROM config_i18n").run();
    const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
    put.run("site_url", "https://x.example");
    put.run("default_language", "es");
    put.run("site_languages", ""); // single language
    put.run("page_index_title", "Inicio");
    for (let i = 1; i <= 12; i++) {
      insertArticle({ title: `Post ${i}`, slug: `post-${i}`, content: `Contenido ${i}`, lang: null });
    }
    const b = build();
    const blogIndex = b.read("blog/index.html");
    assert.ok(blogIndex.includes('href="/blog/2/" class="pager-link"') || blogIndex.includes('href="/blog/2/"'), blogIndex);
    const blog2 = b.read("blog/2/index.html");
    assert.ok(blog2.includes("<title>Blog (página 2)"), blog2);
    // no "hreflang" in any blog file
    const allBlogFiles = ["blog/index.html", "blog/2/index.html", "blog/post-1.html"];
    for (const f of allBlogFiles) {
      if (b.exists(f)) {
        const content = b.read(f);
        assert.ok(!content.includes("hreflang"), `${f} should not contain hreflang`);
      }
    }
    // no "inLanguage" in blog post JSON-LD
    const post1 = b.read("blog/post-1.html");
    assert.ok(!post1.includes('"inLanguage"'), "post should not contain inLanguage in single-language build");
  });
});
