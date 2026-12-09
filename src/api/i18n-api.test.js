import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so point it at a throwaway dir
// before anything that imports it loads.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-i18n-api-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-i18n-api";
process.env.UPLOADS_DIR = mkdtempSync(join(tmpdir(), "bl-site-i18n-uploads-"));
// Write routes schedule a real Eleventy build 400ms later; this suite is about
// the API, not the site it regenerates.
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const siteRouter = (await import("./site.js")).default;
const blogRouter = (await import("./blog.js")).default;
const setupRouter = (await import("./setup.js")).default;

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/site", siteRouter);
  app.use("/api/blog", blogRouter);
  app.use("/api/setup", setupRouter);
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
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(key, value);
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

describe("GET /api/site/config lang", () => {
  test("config?lang=de with de enabled returns de translation and empty string for untranslated key", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");
    setRawConfig("page_index_title", "Inicio ES");
    setRawConfig("page_index_subtitle", "Sub ES");
    db.prepare("INSERT OR REPLACE INTO config_i18n (key, lang, value) VALUES (?, ?, ?)").run(
      "page_index_title",
      "de",
      "Start DE",
    );

    const res = await call("GET", "/api/site/config?lang=de");
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.page_index_title, "Start DE");
    // Translatable but not translated -> empty string (no fallback).
    assert.equal(body.page_index_subtitle, "");
    // Non-translatable public key stays as the base config value.
    assert.equal(body.site_languages, "es,de");
    assert.equal(body.lang, "de");
    // The panel filters a translation's payload with this list.
    assert.ok(body.translatable_keys.includes("page_index_title"));
    assert.ok(!body.translatable_keys.includes("shop_vendidos_title"));
  });

  test("config?lang=fr returns 400 when fr is not enabled", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");
    const res = await call("GET", "/api/site/config?lang=fr");
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "Idioma no válido");
  });

  test("config?lang=<default> equals the plain response", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");
    setRawConfig("page_index_title", "Inicio ES");
    db.prepare("INSERT OR REPLACE INTO config_i18n (key, lang, value) VALUES (?, ?, ?)").run(
      "page_index_title",
      "de",
      "Start DE",
    );

    const plain = await (await call("GET", "/api/site/config")).json();
    const withDefault = await (await call("GET", "/api/site/config?lang=es")).json();
    assert.deepEqual(withDefault, plain);
    assert.equal(withDefault.lang, undefined);
  });
});

describe("POST /api/site/texts lang", () => {
  test("lang=de writes config_i18n and leaves config untouched", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");
    setRawConfig("page_index_title", "Inicio ES");

    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { lang: "de", page_index_title: "Start DE", sector: "Fahrradwerkstatt" },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { success: true });

    const row = db
      .prepare("SELECT value FROM config_i18n WHERE key = ? AND lang = ?")
      .get("page_index_title", "de");
    assert.equal(row.value, "Start DE");
    assert.equal(
      db.prepare("SELECT value FROM config_i18n WHERE key = 'sector' AND lang = 'de'").get().value,
      "Fahrradwerkstatt",
    );
    // Base (default-language) value untouched.
    assert.equal(
      db.prepare("SELECT value FROM config WHERE key = ?").get("page_index_title").value,
      "Inicio ES",
    );
  });

  test("lang=de with a non-translatable key is rejected and nothing is written", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");

    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { lang: "de", accent_color: "#ff0000" },
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "Campo no traducible: accent_color");

    const row = db
      .prepare("SELECT value FROM config_i18n WHERE key = ? AND lang = ?")
      .get("accent_color", "de");
    assert.equal(row, undefined);
  });

  test("lang absent behaves as before (writes base config)", async () => {
    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { page_index_title: "Hola" },
    });
    assert.equal(res.status, 200);
    assert.equal(
      db.prepare("SELECT value FROM config WHERE key = ?").get("page_index_title").value,
      "Hola",
    );
    const i18n = db.prepare("SELECT COUNT(*) AS n FROM config_i18n").get().n;
    assert.equal(i18n, 0);
  });

  test("site_languages validation: missing default -> 400, unknown code -> 400, ok stored normalised", async () => {
    setRawConfig("default_language", "es");

    const missingDefault = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { site_languages: "de,en" },
    });
    assert.equal(missingDefault.status, 400);
    assert.equal((await missingDefault.json()).error, "Valor no válido para site_languages");

    const unknown = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { site_languages: "de,xx" },
    });
    assert.equal(unknown.status, 400);

    const ok = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { site_languages: " DE, es , EN " },
    });
    assert.equal(ok.status, 200);
    assert.equal(
      db.prepare("SELECT value FROM config WHERE key = ?").get("site_languages").value,
      "de,es,en",
    );
  });

  test("default_language is not written by /texts", async () => {
    setRawConfig("default_language", "es");
    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { default_language: "de", page_index_title: "Hola" },
    });
    assert.equal(res.status, 200);
    // Not in the allowed list, so it must not be stored.
    const row = db.prepare("SELECT value FROM config WHERE key = ?").get("default_language");
    assert.equal(row.value, "es");
  });

  test("site_style 'despacho' accepted, 'neon' rejected", async () => {
    const ok = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { site_style: "despacho" },
    });
    assert.equal(ok.status, 200);
    assert.equal(db.prepare("SELECT value FROM config WHERE key = ?").get("site_style").value, "despacho");

    const bad = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { site_style: "neon" },
    });
    assert.equal(bad.status, 400);
  });
});

async function createPost(body) {
  const res = await call("POST", "/api/blog/posts", { token: TOKEN, body });
  const json = await res.json();
  return { res, json };
}

describe("Blog posts lang/translation_of", () => {
  test("POST with lang es + translation_of an original -> 201 with columns set", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "de");

    const { res: r1, json: original } = await createPost({
      title: "Original DE",
      content: "<p>Hallo</p>",
      status: "published",
    });
    assert.equal(r1.status, 201);
    assert.equal(original.lang, null); // default language stored as NULL
    assert.equal(original.translation_of, null);

    const { res: r2, json: tr } = await createPost({
      title: "Traduccion ES",
      content: "<p>Hola</p>",
      status: "published",
      lang: "es",
      translation_of: original.id,
    });
    assert.equal(r2.status, 201);
    assert.equal(tr.lang, "es");
    assert.equal(tr.translation_of, original.id);
  });

  test("a second es translation of the same original -> 409", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "de");

    const { json: original } = await createPost({
      title: "Original DE",
      content: "<p>Hallo</p>",
    });
    const { res: r2 } = await createPost({
      title: "Traduccion ES",
      content: "<p>Hola</p>",
      lang: "es",
      translation_of: original.id,
    });
    assert.equal(r2.status, 201);

    const { res: r3, json: body } = await createPost({
      title: "Otra ES",
      content: "<p>Hola otra vez</p>",
      lang: "es",
      translation_of: original.id,
    });
    assert.equal(r3.status, 409);
    assert.equal(body.error, "Ya existe una traducción en ese idioma");
  });

  test("translation_of pointing at a translation is stored as the original's id", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "de");

    const { json: original } = await createPost({ title: "Orig", content: "<p>DE</p>" });
    const { json: es } = await createPost({
      title: "ES",
      content: "<p>ES</p>",
      lang: "es",
      translation_of: original.id,
    });
    assert.equal(es.translation_of, original.id);

    // Point at the ES translation; should be normalised to the original.
    const { res, json: en } = await createPost({
      title: "EN",
      content: "<p>EN</p>",
      lang: "en",
      translation_of: es.id,
    });
    assert.equal(res.status, 201);
    assert.equal(en.translation_of, original.id);
  });

  test("lang 'fr' is rejected with 400", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");
    const { res, json } = await createPost({ title: "T", content: "<p>x</p>", lang: "fr" });
    assert.equal(res.status, 400);
    assert.equal(json.error, "Idioma no válido");
  });

  test("PUT can change lang", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");
    const { json: post } = await createPost({ title: "T", content: "<p>x</p>" });
    assert.equal(post.lang, null);

    const res = await call("PUT", `/api/blog/posts/${post.id}`, {
      token: TOKEN,
      body: { lang: "de" },
    });
    assert.equal(res.status, 200);
    const updated = await res.json();
    assert.equal(updated.lang, "de");
  });
});

describe("POST /api/setup/complete i18n/layout", () => {
  test("stores languages, default language and site_style", async () => {
    const res = await call("POST", "/api/setup/complete", {
      body: {
        companyName: "Acme",
        sector: "Tech",
        panelPassword: "password123",
        languages: ["de", "es", "en"],
        defaultLanguage: "de",
        siteStyle: "despacho",
      },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { success: true });

    assert.equal(
      db.prepare("SELECT value FROM config WHERE key = ?").get("default_language").value,
      "de",
    );
    assert.equal(
      db.prepare("SELECT value FROM config WHERE key = ?").get("site_languages").value,
      "de,es,en",
    );
    assert.equal(
      db.prepare("SELECT value FROM config WHERE key = ?").get("site_style").value,
      "despacho",
    );
  });

  test("defaultLanguage not in languages -> 400 and nothing stored", async () => {
    const res = await call("POST", "/api/setup/complete", {
      body: {
        companyName: "Acme",
        sector: "Tech",
        panelPassword: "password123",
        languages: ["es", "en"],
        defaultLanguage: "de",
      },
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /idioma por defecto/i);

    // Nothing written (not even company_name / jwt_secret).
    const count = db.prepare("SELECT COUNT(*) AS n FROM config").get().n;
    assert.equal(count, 0);
  });

  test("without new fields stores site_style calida and no language keys", async () => {
    const res = await call("POST", "/api/setup/complete", {
      body: {
        companyName: "Acme",
        sector: "Tech",
        panelPassword: "password123",
      },
    });
    assert.equal(res.status, 200);

    assert.equal(
      db.prepare("SELECT value FROM config WHERE key = ?").get("site_style").value,
      "calida",
    );
    assert.equal(db.prepare("SELECT value FROM config WHERE key = ?").get("default_language"), undefined);
    assert.equal(db.prepare("SELECT value FROM config WHERE key = ?").get("site_languages"), undefined);
  });
});
