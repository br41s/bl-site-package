import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so point it at a throwaway dir
// before anything that imports it loads.
process.env.DB_PATH = join(
  mkdtempSync(join(tmpdir(), "bl-site-blog-google-noindex-")),
  "app.db",
);
process.env.JWT_SECRET = "test-secret-for-blog-google-noindex";
process.env.UPLOADS_DIR = mkdtempSync(join(tmpdir(), "bl-site-noindex-uploads-"));
// The write routes schedule a real Eleventy build 400ms later; this suite is
// about the flag the API stores; src/build/google-noindex.test.js builds.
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

const flags = () =>
  Object.fromEntries(
    db.prepare("SELECT slug, google_noindex FROM articles").all().map((a) => [a.slug, a.google_noindex]),
  );

describe("PUT /api/blog/posts/:id google_noindex", () => {
  test("hides the post and its translations, from either of them, and shows them again", async () => {
    const original = insertArticle({ title: "A", slug: "a", content: "x" });
    const translation = insertArticle({ title: "B", slug: "b", content: "x", lang: "en", translationOf: original });
    insertArticle({ title: "C", slug: "c", content: "x" });
    const hide = await call("PUT", `/api/blog/posts/${translation}`, { token: TOKEN, body: { google_noindex: true } });
    assert.equal(hide.status, 200);
    assert.deepEqual(flags(), { a: 1, b: 1, c: 0 });
    await call("PUT", `/api/blog/posts/${original}`, { token: TOKEN, body: { google_noindex: false } });
    assert.deepEqual(flags(), { a: 0, b: 0, c: 0 });
  });

  test("on its own it leaves no revision and the text untouched", async () => {
    const id = insertArticle({ title: "A", slug: "a", content: "x" });
    const before = db.prepare("SELECT * FROM articles WHERE id = ?").get(id);
    await call("PUT", `/api/blog/posts/${id}`, { token: TOKEN, body: { google_noindex: true, author: "panel" } });
    assert.deepEqual(db.prepare("SELECT * FROM articles WHERE id = ?").get(id), { ...before, google_noindex: 1 });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM article_revisions").get().n, 0);
  });

  test("an ordinary edit keeps the flag and still leaves its revision", async () => {
    const id = insertArticle({ title: "A", slug: "a", content: "x" });
    await call("PUT", `/api/blog/posts/${id}`, { token: TOKEN, body: { google_noindex: true } });
    await call("PUT", `/api/blog/posts/${id}`, { token: TOKEN, body: { title: "A2" } });
    assert.deepEqual(flags(), { a: 1 });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM article_revisions").get().n, 1);
  });

  test("only true or false, and only signed in", async () => {
    const id = insertArticle({ title: "A", slug: "a", content: "x" });
    for (const value of ["true", 1, null]) {
      const res = await call("PUT", `/api/blog/posts/${id}`, { token: TOKEN, body: { google_noindex: value } });
      assert.equal(res.status, 400);
    }
    assert.equal((await call("PUT", `/api/blog/posts/${id}`, { body: { google_noindex: true } })).status, 401);
    assert.deepEqual(flags(), { a: 0 });
  });
});
