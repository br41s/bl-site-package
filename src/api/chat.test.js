import { test, describe, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so point it at a throwaway dir
// before anything that imports it is loaded.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-chat-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-chat";
// The new tests publish and save texts, which would otherwise schedule a real
// Eleventy build 400ms later.
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const chatRouter = (await import("./chat.js")).default;
const siteRouter = (await import("./site.js")).default;

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

// Direct write, not setConfig(): setConfig calls scheduleRebuild(), which
// would kick off a real Eleventy build in the middle of the test run.
function setRawConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(
    key,
    value,
  );
}

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/chat", chatRouter);
  app.use("/api/site", siteRouter);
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
  db.prepare("DELETE FROM config").run();
  db.prepare("DELETE FROM chat_history").run();
  db.prepare("DELETE FROM chat_proposals").run();
  db.prepare("DELETE FROM config_revisions").run();
  setRawConfig("openrouter_api_key", "test-key");
});

function post(path, body) {
  return fetch(baseUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-panel-token": TOKEN },
    body: JSON.stringify(body || {}),
  });
}

async function applyProposal(id) {
  const res = await post(`/api/chat/proposals/${id}/apply`);
  return { status: res.status, body: await res.json() };
}

function send(message = "Escribe un artículo") {
  return fetch(baseUrl + "/api/chat/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-panel-token": TOKEN },
    body: JSON.stringify({ message }),
  });
}

// Stub only OpenRouter; the test's own call to the local server has to go
// through the real fetch.
function stubOpenRouter(handler) {
  const realFetch = globalThis.fetch;
  const calls = [];
  const fetchMock = mock.method(globalThis, "fetch", async (url, opts) => {
    if (typeof url === "string" && url.includes("openrouter.ai")) {
      calls.push({ url, opts });
      return handler(calls.length, opts);
    }
    return realFetch(url, opts);
  });
  return { calls, restore: () => fetchMock.mock.restore() };
}

function timeoutError() {
  return new DOMException("The operation timed out", "TimeoutError");
}

function completion(content) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  };
}

describe("POST /api/chat/send — upstream deadlines", () => {
  test("every attempt carries an abort signal, so nothing waits forever", async () => {
    const stub = stubOpenRouter(() => completion("Hola"));

    const res = await send();
    assert.equal(res.status, 200);
    assert.equal(stub.calls.length, 1);
    assert.ok(stub.calls[0].opts.signal instanceof AbortSignal);

    stub.restore();
  });

  test("answers 504 instead of hanging when the model never responds", async () => {
    const stub = stubOpenRouter(() => {
      throw timeoutError();
    });

    const res = await send();
    const body = await res.json();

    assert.equal(res.status, 504);
    assert.equal(body.error, "timeout");
    // The panel only renders `reply`, so a bare error code would show the
    // client "Sin respuesta".
    assert.ok(body.reply.length > 0);

    stub.restore();
  });

  test("a wedged model doesn't lose the run — the next one still answers", async () => {
    const stub = stubOpenRouter((call) => {
      if (call === 1) throw timeoutError();
      return completion("Aquí tienes el artículo");
    });

    const res = await send();
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.reply, "Aquí tienes el artículo");
    assert.equal(stub.calls.length, 2);
    // It fell back to a different model rather than retrying the wedged one.
    assert.notEqual(
      JSON.parse(stub.calls[1].opts.body).model,
      JSON.parse(stub.calls[0].opts.body).model,
    );

    stub.restore();
  });

  test("a failure that isn't a timeout is still a 500, not a 504", async () => {
    const stub = stubOpenRouter(() => {
      throw new TypeError("fetch failed");
    });

    const res = await send();
    assert.equal(res.status, 500);

    stub.restore();
  });
});

describe("POST /api/chat/send — which model is asked first", () => {
  test("with no model configured it asks for the paid Claude Haiku 5.5", async () => {
    const stub = stubOpenRouter(() => completion("Hola"));

    const res = await send();
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(stub.calls[0].opts.body).model, "anthropic/claude-haiku-5.5");

    stub.restore();
  });

  test("a model the customer saved wins, including a free one", async () => {
    setRawConfig("ai_model", "openai/gpt-oss-20b:free");
    const stub = stubOpenRouter(() => completion("Hola"));

    const res = await send();
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(stub.calls[0].opts.body).model, "openai/gpt-oss-20b:free");

    stub.restore();
  });

  test("a key with no credit (402 on the paid default) still gets an answer from a free model", async () => {
    const stub = stubOpenRouter((call) => {
      if (call === 1) {
        return { ok: false, status: 402, text: async () => '{"error":{"message":"Insufficient credits"}}' };
      }
      return completion("Aquí tienes");
    });

    const res = await send();
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(stub.calls[0].opts.body).model, "anthropic/claude-haiku-5.5");
    assert.match(JSON.parse(stub.calls[1].opts.body).model, /:free$/);

    stub.restore();
  });

  test("any other upstream error is still a 502 and does not burn through every model", async () => {
    const stub = stubOpenRouter(() => ({ ok: false, status: 500, text: async () => "{}" }));

    const res = await send();
    assert.equal(res.status, 502);
    assert.equal(stub.calls.length, 1);

    stub.restore();
  });
});

// The translation helpers identify their own calls by the system prompt
// ("Translate from … to …"); the chat call is the one that isn't one.
function isTranslationCall(opts) {
  const body = JSON.parse(opts.body);
  const system = body.messages.find((m) => m.role === "system");
  return Boolean(system && system.content.includes("Translate from"));
}

function translationAnswer(opts) {
  const body = JSON.parse(opts.body);
  const user = body.messages.find((m) => m.role === "user").content;
  const keys = [...user.matchAll(/<<<([A-Za-z0-9_]+)>>>/g)]
    .map((match) => match[1])
    .filter((key) => key !== "END");
  const content =
    keys.map((key) => `<<<${key}>>>\n${key} traducido`).join("\n") +
    "\n<<<END>>>";
  return completion(content);
}

const CREATE_ARTICLE_ACTION =
  '<ACTION>{"type":"create_article","data":{"title":"Guía de compras","content":"Contenido del artículo.","excerpt":"Resumen del artículo.","status":"draft"}}</ACTION>';

describe("applying a proposal writes every language", () => {
  beforeEach(() => {
    db.prepare("DELETE FROM articles").run();
    db.prepare("DELETE FROM config_i18n").run();
  });

  test("a single-language site makes no extra call and reports no translations", async () => {
    const stub = stubOpenRouter(() =>
      completion("Te enseño el artículo.\n\n" + CREATE_ARTICLE_ACTION),
    );
    try {
      const res = await send();
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(body.proposal.articles[0].title, "Guía de compras");
      // Nothing is written until the customer applies it.
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM articles").get().n, 0);

      const applied = await applyProposal(body.proposal.id);
      assert.equal(applied.status, 200);
      assert.equal(stub.calls.length, 1);
      assert.equal(applied.body.articles.length, 1);
      assert.equal(applied.body.message, "");
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM articles").get().n, 1);
    } finally {
      stub.restore();
    }
  });

  test("a three-language site creates the article in every language", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const stub = stubOpenRouter((call, opts) => {
      if (!isTranslationCall(opts)) {
        return completion("Te enseño el artículo.\n\n" + CREATE_ARTICLE_ACTION);
      }
      return translationAnswer(opts);
    });
    try {
      const body = await (await send()).json();
      const applied = await applyProposal(body.proposal.id);

      assert.equal(stub.calls.length, 3);
      assert.equal(applied.body.message, "🌐 También en: Deutsch, English.");
      assert.deepEqual(applied.body.translations.done, ["de", "en"]);
      const rows = db.prepare("SELECT * FROM articles ORDER BY id").all();
      assert.equal(rows.length, 3);
      assert.equal(rows.filter((row) => row.translation_of === applied.body.articles[0]).length, 2);
    } finally {
      stub.restore();
    }
  });

  test("one language failing is named and the others still land", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const stub = stubOpenRouter((call, opts) => {
      if (!isTranslationCall(opts)) {
        return completion("Te enseño el artículo.\n\n" + CREATE_ARTICLE_ACTION);
      }
      const system = JSON.parse(opts.body).messages.find((m) => m.role === "system").content;
      if (system.includes("to Deutsch")) return { ok: false, status: 500, text: async () => "" };
      return translationAnswer(opts);
    });
    try {
      const body = await (await send()).json();
      const applied = await applyProposal(body.proposal.id);
      assert.ok(applied.body.message.includes("⚠️ No pude traducirlo a: Deutsch"));
      assert.ok(applied.body.message.includes("🌐 También en: English"));
      assert.deepEqual(applied.body.translations.failed, [{ lang: "de", error: "upstream_500" }]);
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM articles").get().n, 2);
    } finally {
      stub.restore();
    }
  });

  test("applied texts are translated, and undo takes the translations back too", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    setRawConfig("page_index_title", "Inicio viejo");
    const action = '<ACTION>{"type":"update_texts","data":{"page_index_title":"Inicio nuevo"}}</ACTION>';
    const stub = stubOpenRouter((call, opts) => {
      if (!isTranslationCall(opts)) return completion("Te lo enseño.\n\n" + action);
      return translationAnswer(opts);
    });
    try {
      const body = await (await send()).json();
      const applied = await applyProposal(body.proposal.id);
      assert.equal(applied.status, 200);
      assert.equal(stub.calls.length, 3);
      assert.deepEqual(applied.body.translations.done, ["de", "en"]);
      const i18n = () =>
        db.prepare("SELECT lang, value FROM config_i18n WHERE key = 'page_index_title' ORDER BY lang").all();
      assert.deepEqual(i18n().map((r) => r.value), ["page_index_title traducido", "page_index_title traducido"]);

      const undo = await post("/api/site/texts/revert", { batch: applied.body.batch });
      assert.equal(undo.status, 200);
      assert.equal(db.prepare("SELECT value FROM config WHERE key = 'page_index_title'").get().value, "Inicio viejo");
      // The translations did not exist before: undone to empty.
      assert.deepEqual(i18n().map((r) => r.value), ["", ""]);
    } finally {
      stub.restore();
    }
  });
});

