import { test, describe, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so point it at a throwaway dir
// before anything that imports it loads.
process.env.DB_PATH = join(
  mkdtempSync(join(tmpdir(), "bl-site-translate-api-")),
  "app.db",
);
process.env.JWT_SECRET = "test-secret-for-translate-api";
process.env.UPLOADS_DIR = mkdtempSync(join(tmpdir(), "bl-site-translate-uploads-"));
// The write routes schedule a real Eleventy build 400ms later; this suite is
// about the API, not the site it regenerates.
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const siteRouter = (await import("./site.js")).default;
const blogRouter = (await import("./blog.js")).default;

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/site", siteRouter);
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
  delete process.env.OPENROUTER_API_KEY;
  setRawConfig("openrouter_api_key", "test-key");
});

// Direct writes to avoid scheduleRebuild() side effects from setConfig().
function setRawConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(
    key,
    value,
  );
}

function getConfigI18n(key, lang) {
  return db
    .prepare("SELECT value FROM config_i18n WHERE key = ? AND lang = ?")
    .get(key, lang);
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

// Stub only OpenRouter; the test's own call to the local server has to go
// through the real fetch.
function stubOpenRouter(handler) {
  const calls = [];
  const realFetch = globalThis.fetch;
  const fetchMock = mock.method(globalThis, "fetch", async (url, opts) => {
    if (typeof url === "string" && url.includes("openrouter.ai")) {
      calls.push({ url, opts });
      return handler(calls.length - 1, opts);
    }
    return realFetch(url, opts);
  });
  return { calls, restore: () => fetchMock.mock.restore() };
}

function completion(content) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  };
}

function translatedValue(key, lang) {
  const de = lang === "de";
  if (key === "title") return de ? "Titel DE" : "Title EN";
  if (key === "excerpt") return de ? "Auszug DE" : "Excerpt EN";
  if (key === "content") return de ? "Inhalt DE" : "Content EN";
  if (key === "cta_label") return de ? "Kaufen" : "Buy";
  if (key === "image_alt") return de ? "Bild" : "Photo";
  return `${key} ${lang.toUpperCase()}`;
}

// The target language is named in the system prompt ("to Deutsch"/"to
// English"); the requested keys are the markers in the user message.
function defaultAnswer(_index, opts) {
  const body = JSON.parse(opts.body);
  const system = body.messages.find((m) => m.role === "system").content;
  const user = body.messages.find((m) => m.role === "user").content;
  const lang = system.includes("to Deutsch") ? "de" : "en";
  const keys = [...user.matchAll(/<<<([A-Za-z0-9_]+)>>>/g)]
    .map((m) => m[1])
    .filter((k) => k !== "END");
  const content =
    keys.map((key) => `<<<${key}>>>\n${translatedValue(key, lang)}`).join("\n") +
    "\n<<<END>>>";
  return completion(content);
}

async function createArticle(overrides = {}) {
  const res = await call("POST", "/api/blog/posts", {
    token: TOKEN,
    body: {
      title: "Título original",
      content: "Contenido original del artículo.",
      excerpt: "Resumen original.",
      status: "published",
      cta_url: "https://example.com/productos/guia",
      cta_label: "Comprar",
      image_url: "/uploads/foto.webp",
      image_alt: "Foto del producto",
      badges: "seo, pymes",
      ...overrides,
    },
  });
  assert.equal(res.status, 201);
  return res.json();
}

function memberRows(originalId) {
  return db
    .prepare("SELECT * FROM articles WHERE translation_of = ? ORDER BY lang")
    .all(originalId);
}

describe("POST /api/blog/posts/:id/translate", () => {
  test("a single-language site answers with empty arrays and calls no model", async () => {
    const original = await createArticle();
    const stub = stubOpenRouter(defaultAnswer);
    try {
      const res = await call("POST", `/api/blog/posts/${original.id}/translate`, {
        token: TOKEN,
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body, {
        success: true,
        created: [],
        updated: [],
        failed: [],
        skipped: [],
      });
      assert.equal(stub.calls.length, 0);
    } finally {
      stub.restore();
    }
  });

  test("creates one published translation per enabled language, in parallel", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const original = await createArticle();
    const stub = stubOpenRouter(defaultAnswer);
    try {
      const res = await call("POST", `/api/blog/posts/${original.id}/translate`, {
        token: TOKEN,
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body.created, [
        { lang: "de", id: body.created[0].id, slug: "titel-de" },
        { lang: "en", id: body.created[1].id, slug: "title-en" },
      ]);
      assert.deepEqual(body.failed, []);
      assert.deepEqual(body.skipped, []);
      assert.equal(stub.calls.length, 2);

      const rows = memberRows(original.id);
      assert.equal(rows.length, 2);
      for (const row of rows) {
        assert.equal(row.status, "published");
        assert.equal(row.cta_url, "https://example.com/productos/guia");
        assert.equal(row.image_url, "/uploads/foto.webp");
        assert.equal(row.badges, "seo, pymes");
        assert.equal(row.translation_of, original.id);
      }
      assert.deepEqual(
        rows.map((r) => r.lang),
        ["de", "en"],
      );
      assert.equal(rows[0].slug, "titel-de");
      assert.equal(rows[1].slug, "title-en");
      assert.equal(rows[0].title, "Titel DE");
    } finally {
      stub.restore();
    }
  });

  test("a second call skips every existing language without calling the model", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const original = await createArticle();
    const stub = stubOpenRouter(defaultAnswer);
    try {
      await call("POST", `/api/blog/posts/${original.id}/translate`, {
        token: TOKEN,
      });
      assert.equal(stub.calls.length, 2);

      const res = await call("POST", `/api/blog/posts/${original.id}/translate`, {
        token: TOKEN,
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body.created, []);
      assert.deepEqual(body.updated, []);
      assert.deepEqual(body.skipped, [
        { lang: "de", reason: "exists" },
        { lang: "en", reason: "exists" },
      ]);
      assert.equal(stub.calls.length, 2);
    } finally {
      stub.restore();
    }
  });

  test("refresh rewrites the translations, keeps the slugs and takes a revision each", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const original = await createArticle();
    const stub = stubOpenRouter(defaultAnswer);
    try {
      const first = await (
        await call("POST", `/api/blog/posts/${original.id}/translate`, {
          token: TOKEN,
        })
      ).json();
      const before = memberRows(original.id);

      const res = await call("POST", `/api/blog/posts/${original.id}/translate`, {
        token: TOKEN,
        body: { refresh: true },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(
        body.updated.map((u) => u.lang),
        ["de", "en"],
      );
      assert.equal(body.created.length, 0);
      assert.equal(stub.calls.length, 4);

      const after = memberRows(original.id);
      assert.deepEqual(
        after.map((r) => r.slug),
        before.map((r) => r.slug),
      );
      for (const row of first.created) {
        const revisions = db
          .prepare("SELECT author FROM article_revisions WHERE article_id = ?")
          .all(row.id);
        assert.equal(revisions.length, 1);
        assert.equal(revisions[0].author, "translation");
      }
    } finally {
      stub.restore();
    }
  });

  test("one language failing leaves no row and does not stop the other", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const original = await createArticle();
    const stub = stubOpenRouter((_i, opts) => {
      const body = JSON.parse(opts.body);
      const system = body.messages.find((m) => m.role === "system").content;
      if (system.includes("to Deutsch")) {
        return { ok: false, status: 500, text: async () => "" };
      }
      return defaultAnswer(_i, opts);
    });
    try {
      const res = await call("POST", `/api/blog/posts/${original.id}/translate`, {
        token: TOKEN,
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(
        body.created.map((c) => c.lang),
        ["en"],
      );
      assert.deepEqual(body.failed, [
        { lang: "de", error: "upstream_500" },
      ]);
      const rows = memberRows(original.id);
      assert.deepEqual(
        rows.map((r) => r.lang),
        ["en"],
      );
    } finally {
      stub.restore();
    }
  });

  test("refuses a translation, an unknown id, a missing key and a bad refresh", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const original = await createArticle();
    const stub = stubOpenRouter(defaultAnswer);
    try {
      const created = await (
        await call("POST", `/api/blog/posts/${original.id}/translate`, {
          token: TOKEN,
        })
      ).json();

      const onTranslation = await call(
        "POST",
        `/api/blog/posts/${created.created[0].id}/translate`,
        { token: TOKEN },
      );
      assert.equal(onTranslation.status, 400);
      assert.equal(
        (await onTranslation.json()).error,
        "Traduce el artículo original, no una traducción",
      );

      const unknown = await call("POST", "/api/blog/posts/999999/translate", {
        token: TOKEN,
      });
      assert.equal(unknown.status, 404);
      assert.equal((await unknown.json()).error, "Artículo no encontrado");

      const badRefresh = await call(
        "POST",
        `/api/blog/posts/${original.id}/translate`,
        { token: TOKEN, body: { refresh: "yes" } },
      );
      assert.equal(badRefresh.status, 400);
      assert.equal(
        (await badRefresh.json()).error,
        "refresh debe ser booleano",
      );

      const noToken = await call(
        "POST",
        `/api/blog/posts/${original.id}/translate`,
      );
      assert.equal(noToken.status, 401);

      db.prepare("DELETE FROM config WHERE key = 'openrouter_api_key'").run();
      const noKey = await call("POST", `/api/blog/posts/${original.id}/translate`, {
        token: TOKEN,
        body: { refresh: true },
      });
      assert.equal(noKey.status, 400);
      assert.equal((await noKey.json()).error, "no_api_key");
    } finally {
      stub.restore();
    }
  });
});

describe("POST /api/site/texts/translate", () => {
  test("a single-language site answers with empty arrays and calls no model", async () => {
    const stub = stubOpenRouter(defaultAnswer);
    try {
      const res = await call("POST", "/api/site/texts/translate", {
        token: TOKEN,
        body: { keys: ["page_index_title"] },
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        success: true,
        translated: [],
        failed: [],
        skipped: [],
      });
      assert.equal(stub.calls.length, 0);
    } finally {
      stub.restore();
    }
  });

  test("writes config_i18n for every target and reports what it skipped", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    setRawConfig("page_index_title", "Inicio");
    setRawConfig("page_quienes_desc", "Quiénes somos.");
    setRawConfig("page_blog_subtitle", "");
    setRawConfig("site_url", "https://example.com");

    const stub = stubOpenRouter(defaultAnswer);
    try {
      const res = await call("POST", "/api/site/texts/translate", {
        token: TOKEN,
        body: {
          keys: [
            "page_index_title",
            "page_quienes_desc",
            "site_url",
            "page_blog_subtitle",
          ],
        },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(
        body.translated.map((t) => t.lang),
        ["de", "en"],
      );
      assert.deepEqual(body.translated[0].keys, [
        "page_index_title",
        "page_quienes_desc",
      ]);
      assert.deepEqual(body.failed, []);
      assert.deepEqual(body.skipped, [
        { key: "site_url", reason: "not_translatable" },
        { key: "page_blog_subtitle", reason: "empty" },
      ]);
      assert.equal(stub.calls.length, 2);

      assert.equal(
        getConfigI18n("page_index_title", "de").value,
        "page_index_title DE",
      );
      assert.equal(
        getConfigI18n("page_quienes_desc", "en").value,
        "page_quienes_desc EN",
      );
    } finally {
      stub.restore();
    }
  });

  test("rejects a malformed keys list and a missing API key", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");
    setRawConfig("page_index_title", "Inicio");

    const badList = await call("POST", "/api/site/texts/translate", {
      token: TOKEN,
      body: { keys: "page_index_title" },
    });
    assert.equal(badList.status, 400);
    assert.equal(
      (await badList.json()).error,
      "keys debe ser una lista de claves",
    );

    const noToken = await call("POST", "/api/site/texts/translate", {
      body: { keys: ["page_index_title"] },
    });
    assert.equal(noToken.status, 401);

    db.prepare("DELETE FROM config WHERE key = 'openrouter_api_key'").run();
    const stub = stubOpenRouter(defaultAnswer);
    try {
      const noKey = await call("POST", "/api/site/texts/translate", {
        token: TOKEN,
        body: { keys: ["page_index_title"] },
      });
      assert.equal(noKey.status, 400);
      assert.equal((await noKey.json()).error, "no_api_key");
      assert.equal(stub.calls.length, 0);
    } finally {
      stub.restore();
    }
  });
});
