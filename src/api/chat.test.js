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
  setRawConfig("openrouter_api_key", "test-key");
});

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
  test("with no model configured it asks for the paid gpt-oss-120b", async () => {
    const stub = stubOpenRouter(() => completion("Hola"));

    const res = await send();
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(stub.calls[0].opts.body).model, "openai/gpt-oss-120b");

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
    assert.equal(JSON.parse(stub.calls[0].opts.body).model, "openai/gpt-oss-120b");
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

describe("POST /api/chat/send — the agent writes every language", () => {
  beforeEach(() => {
    db.prepare("DELETE FROM articles").run();
    db.prepare("DELETE FROM config_i18n").run();
  });

  test("a single-language site makes no extra call and reports no translations", async () => {
    const stub = stubOpenRouter(() =>
      completion("He creado el artículo.\n\n" + CREATE_ARTICLE_ACTION),
    );
    try {
      const res = await send();
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(stub.calls.length, 1);
      assert.ok(!body.reply.includes("🌐"));
      assert.ok(!body.reply.includes("⚠️"));
      assert.equal(body.action.type, "article_created");
      assert.equal(typeof body.action.id, "number");
      assert.ok(!("translations" in body.action));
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
        return completion("He creado el artículo.\n\n" + CREATE_ARTICLE_ACTION);
      }
      return translationAnswer(opts);
    });
    try {
      const res = await send();
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(stub.calls.length, 3);
      assert.ok(body.reply.endsWith("🌐 También en: Deutsch, English."));
      assert.deepEqual(body.action.translations.done, ["de", "en"]);
      assert.deepEqual(body.action.translations.failed, []);

      const rows = db.prepare("SELECT * FROM articles ORDER BY id").all();
      assert.equal(rows.length, 3);
      assert.equal(rows[0].id, body.action.id);
      const translated = rows.filter((row) => row.translation_of === body.action.id);
      assert.equal(translated.length, 2);
      assert.deepEqual(
        translated.map((row) => row.lang),
        ["de", "en"],
      );
    } finally {
      stub.restore();
    }
  });

  test("one language failing is named and the others still land", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const stub = stubOpenRouter((call, opts) => {
      if (!isTranslationCall(opts)) {
        return completion("He creado el artículo.\n\n" + CREATE_ARTICLE_ACTION);
      }
      const system = JSON.parse(opts.body).messages.find(
        (m) => m.role === "system",
      ).content;
      if (system.includes("to Deutsch")) {
        return { ok: false, status: 500, text: async () => "" };
      }
      return translationAnswer(opts);
    });
    try {
      const res = await send();
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.ok(body.reply.includes("⚠️ No pude traducirlo a: Deutsch"));
      assert.ok(body.reply.includes("🌐 También en: English"));
      assert.deepEqual(body.action.translations.done, ["en"]);
      assert.deepEqual(body.action.translations.failed, [
        { lang: "de", error: "upstream_500" },
      ]);
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM articles").get().n, 2);
    } finally {
      stub.restore();
    }
  });

  test("an update_texts action translates the saved texts", async () => {
    setRawConfig("site_languages", "es,de,en");
    setRawConfig("default_language", "es");
    const action =
      '<ACTION>{"type":"update_texts","data":{"page_index_title":"Inicio nuevo"}}</ACTION>';
    const stub = stubOpenRouter((call, opts) => {
      if (!isTranslationCall(opts)) {
        return completion("He actualizado el texto.\n\n" + action);
      }
      return translationAnswer(opts);
    });
    try {
      const res = await send();
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(stub.calls.length, 3);
      assert.ok(body.reply.endsWith("🌐 También en: Deutsch, English."));
      assert.deepEqual(body.action.translations.done, ["de", "en"]);

      const rows = db
        .prepare("SELECT lang, value FROM config_i18n WHERE key = ? ORDER BY lang")
        .all("page_index_title");
      assert.deepEqual(
        rows.map((row) => row.lang),
        ["de", "en"],
      );
      assert.deepEqual(
        rows.map((row) => row.value),
        ["page_index_title traducido", "page_index_title traducido"],
      );
    } finally {
      stub.restore();
    }
  });
});

// 2026-12-17: asked to change one paragraph of Shoroban's Servicios, the agent
// sent the whole page_servicios_desc as one sentence and every section vanished.
describe("editing page texts without erasing them", () => {
  const LONG = [
    "## Impresión digital",
    "Ofrecemos impresión para empresas. ".repeat(10),
    "## Rotulación",
    "Rótulos, vinilos y señalización. ".repeat(10),
    "## Inteligencia artificial",
    "Consulta el detalle en [su página](https://partner.example/big.html) o escríbenos.",
  ].join("\n\n");
  const AI_BLOCK = {
    overview: ["printer"],
    ai: {
      title: "Servicios de IA",
      intro: "Lo presta un socio; el detalle está en su web.",
      url: "https://partner.example/big.html",
      label: "Ver todos",
      cards: [{ icon: "chat", title: "Asistente", text: "Responde a tus clientes." }],
    },
  };

  async function agentReplies(text) {
    const stub = stubOpenRouter(() => completion(text));
    try {
      const res = await send("cambia el texto");
      return { body: await res.json(), calls: stub.calls };
    } finally {
      stub.restore();
    }
  }
  const value = (key) => db.prepare("SELECT value FROM config WHERE key = ?").get(key)?.value;

  test("a full rewrite that would drop most of a long body is refused", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const { body } = await agentReplies(
      'Hecho.\n<ACTION>{"type":"update_texts","data":{"page_servicios_desc":"Una sola frase."}}</ACTION>',
    );
    assert.equal(value("page_servicios_desc"), LONG);
    assert.deepEqual(body.action.keys, []);
    assert.ok(body.reply.includes("No sustituí el texto completo"));
  });

  test("a full rewrite of similar length still goes through", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const rewritten = LONG.replace("Rotulación", "Rotulación y cartelería");
    const { body } = await agentReplies(
      `Hecho.\n<ACTION>${JSON.stringify({ type: "update_texts", data: { page_servicios_desc: rewritten } })}</ACTION>`,
    );
    assert.equal(value("page_servicios_desc"), rewritten);
    assert.deepEqual(body.action.keys, ["page_servicios_desc"]);
  });

  test("replace_in_text changes one passage and leaves the rest", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const action = {
      type: "replace_in_text",
      data: {
        key: "page_servicios_desc",
        find: "Consulta el detalle en [su página](https://partner.example/big.html) o escríbenos.",
        replace: "Los presta un socio tecnológico. [Escríbenos](/contacto).",
      },
    };
    const { body } = await agentReplies(`Hecho.\n<ACTION>${JSON.stringify(action)}</ACTION>`);
    const after = value("page_servicios_desc");
    assert.ok(after.includes("## Rotulación"));
    assert.ok(after.endsWith("Los presta un socio tecnológico. [Escríbenos](/contacto)."));
    assert.ok(!after.includes("partner.example"));
    assert.deepEqual(body.action.keys, ["page_servicios_desc"]);
  });

  test("replace_in_text refuses a passage that is missing or repeated", async () => {
    setRawConfig("page_servicios_desc", LONG);
    for (const find of ["no existe", "Ofrecemos impresión para empresas."]) {
      const action = { type: "replace_in_text", data: { key: "page_servicios_desc", find, replace: "x" } };
      const { body } = await agentReplies(`<ACTION>${JSON.stringify(action)}</ACTION>`);
      assert.equal(value("page_servicios_desc"), LONG, find);
      assert.deepEqual(body.action.keys, [], find);
      assert.ok(body.reply.includes("no cambié nada"), find);
    }
  });

  test("update_servicios_ai rewrites the intro and removes the link, keeping the cards", async () => {
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    const { body } = await agentReplies(
      'Hecho.\n<ACTION>{"type":"update_servicios_ai","data":{"intro":"Lo presta un socio tecnológico.","url":""}}</ACTION>',
    );
    const saved = JSON.parse(value("servicios_blocks"));
    assert.equal(saved.ai.intro, "Lo presta un socio tecnológico.");
    assert.equal(saved.ai.url, undefined);
    assert.equal(saved.ai.label, undefined);
    assert.deepEqual(saved.ai.cards, AI_BLOCK.ai.cards);
    assert.deepEqual(saved.overview, AI_BLOCK.overview);
    assert.deepEqual(body.action.keys, ["servicios_blocks"]);
  });

  test("update_servicios_ai refuses a non-https link and a site without the block", async () => {
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    let { body } = await agentReplies('<ACTION>{"type":"update_servicios_ai","data":{"url":"http://x.example"}}</ACTION>');
    assert.equal(JSON.parse(value("servicios_blocks")).ai.url, AI_BLOCK.ai.url);
    assert.deepEqual(body.action.keys, []);
    db.prepare("DELETE FROM config WHERE key = 'servicios_blocks'").run();
    ({ body } = await agentReplies('<ACTION>{"type":"update_servicios_ai","data":{"intro":"x"}}</ACTION>'));
    assert.equal(value("servicios_blocks"), undefined);
    assert.deepEqual(body.action.keys, []);
  });

  test("several ACTION blocks in one reply are all applied", async () => {
    setRawConfig("page_servicios_desc", LONG);
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    const a1 = { type: "update_servicios_ai", data: { url: "" } };
    const a2 = {
      type: "replace_in_text",
      data: { key: "page_servicios_desc", find: "[su página](https://partner.example/big.html)", replace: "nuestro equipo" },
    };
    const { body } = await agentReplies(
      `Hecho.\n<ACTION>${JSON.stringify(a1)}</ACTION>\n<ACTION>${JSON.stringify(a2)}</ACTION>`,
    );
    assert.deepEqual(body.action.keys.sort(), ["page_servicios_desc", "servicios_blocks"]);
    assert.ok(!value("page_servicios_desc").includes("partner.example"));
    assert.equal(JSON.parse(value("servicios_blocks")).ai.url, undefined);
    assert.ok(!body.reply.includes("<ACTION>"));
  });

  test("the agent is shown the current texts and the partner block", async () => {
    setRawConfig("page_servicios_desc", LONG);
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    const { calls } = await agentReplies("Hola.");
    const system = JSON.parse(calls[0].opts.body).messages[0].content;
    assert.ok(system.includes("<<<page_servicios_desc\n## Impresión digital"));
    assert.ok(system.includes("url: https://partner.example/big.html"));
    assert.ok(system.includes("replace_in_text"));
  });
});
