import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so point it at a throwaway dir
// before anything that imports it loads.
process.env.DB_PATH = join(
  mkdtempSync(join(tmpdir(), "bl-site-blog-post-url-")),
  "app.db",
);
process.env.JWT_SECRET = "test-secret-for-blog-post-url";
process.env.UPLOADS_DIR = mkdtempSync(join(tmpdir(), "bl-site-blog-url-uploads-"));
// The write routes schedule a real Eleventy build 400ms later; this suite is
// about the URL the API reports, not the site it regenerates.
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const blogRouter = (await import("./blog.js")).default;

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/blog", blogRouter);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
});

beforeEach(() => {
  db.exec(
    "DELETE FROM config; DELETE FROM config_i18n; DELETE FROM article_edits; DELETE FROM article_revisions; DELETE FROM articles;",
  );
});

// Direct writes to avoid scheduleRebuild() side effects from setConfig().
function setRawConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(
    key,
    value,
  );
}

function setRawConfigI18n(key, lang, value) {
  db.prepare(
    "INSERT OR REPLACE INTO config_i18n (key, lang, value) VALUES (?, ?, ?)",
  ).run(key, lang, value);
}

function insertArticle({ title, slug, content, status = "published", lang = null, translationOf = null }) {
  return db
    .prepare(
      "INSERT INTO articles (title, slug, content, status, lang, translation_of) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(title, slug, content, status, lang, translationOf).lastInsertRowid;
}

function call(method, path, { token, body } = {}) {
  return fetch(baseUrl + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Spanish site with en live (its home title is translated) and de not live.
function seedSpanishSite() {
  setRawConfig("site_languages", "es,de,en");
  setRawConfig("default_language", "es");
  setRawConfig("page_index_title", "Inicio");
  setRawConfigI18n("page_index_title", "en", "Home");

  const a = insertArticle({ title: "Original", slug: "a-es", content: "Cuerpo A" });
  insertArticle({ title: "English", slug: "a-en", content: "Body B", lang: "en", translationOf: a });
  insertArticle({ title: "Deutsch", slug: "a-de", content: "Inhalt C", lang: "de", translationOf: a });
  insertArticle({ title: "Borrador", slug: "b-es-draft", content: "Cuerpo D", status: "draft" });
  return { originalId: a };
}

async function postsBySlug(token) {
  const res = await call("GET", "/api/blog/posts", token ? { token } : {});
  assert.equal(res.status, 200);
  const body = await res.json();
  return new Map(body.posts.map((p) => [p.slug, p]));
}

describe("the blog API reports each post's public URL", () => {
  test("authenticated listing carries the URL the site serves", async () => {
    seedSpanishSite();
    const posts = await postsBySlug(TOKEN);

    assert.equal(posts.get("a-es").url, "/blog/a-es");
    assert.equal(posts.get("a-en").url, "/en/blog/a-en");
    assert.equal(posts.get("a-de").url, null);
    assert.equal(posts.get("b-es-draft").url, null);
    // The raw row is untouched: only `url` was added.
    assert.equal(posts.get("a-es").lang, null);
  });

  test("the anonymous listing hides drafts but keeps the URL", async () => {
    seedSpanishSite();
    const posts = await postsBySlug();

    assert.equal(posts.has("b-es-draft"), false);
    assert.equal(posts.get("a-en").url, "/en/blog/a-en");
  });

  test("a single post carries its URL", async () => {
    seedSpanishSite();
    const res = await call("GET", "/api/blog/posts/a-en");
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.url, "/en/blog/a-en");
  });

  test("the API and the build agree on every URL", async () => {
    seedSpanishSite();
    const posts = await postsBySlug(TOKEN);

    const built = (await import("../../site/_data/articles.js")).default();
    const builtBySlug = new Map(built.map((a) => [a.slug, a]));

    for (const item of built) {
      const post = posts.get(item.slug);
      assert.ok(post, `build has ${item.slug} but the API does not`);
      assert.equal(post.url, item.url, `url mismatch for ${item.slug}`);
    }
    const apiWithUrl = [...posts.values()]
      .filter((p) => p.url !== null)
      .map((p) => p.slug)
      .sort();
    assert.deepEqual(apiWithUrl, [...builtBySlug.keys()].sort());
  });

  test("a default language other than Spanish prefixes the others", async () => {
    setRawConfig("site_languages", "de,es");
    setRawConfig("default_language", "de");
    setRawConfig("page_index_title", "Start");
    setRawConfigI18n("page_index_title", "es", "Inicio");
    insertArticle({ title: "Deutsch", slug: "x-de", content: "Inhalt" });
    insertArticle({ title: "Español", slug: "x-es", content: "Cuerpo", lang: "es" });

    const posts = await postsBySlug(TOKEN);
    assert.equal(posts.get("x-de").url, "/blog/x-de");
    assert.equal(posts.get("x-es").url, "/es/blog/x-es");
  });
});
