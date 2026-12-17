// Its own file (own process) because the chat endpoint's rate limit is 30
// requests a minute per client, and these tests alone send about twenty.
import { test, describe, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so point it at a throwaway dir
// before anything that imports it is loaded.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-chat-proposals-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-chat-proposals";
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

// 2026-12-17: asked to change one paragraph of Shoroban's Servicios, the agent
// sent the whole page_servicios_desc as one sentence and every section vanished.
describe("agent edits: preview, apply, undo", () => {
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
  const change = (body, key) => body.proposal?.changes.find((c) => c.key === key);

  test("nothing is written until the customer applies the proposal", async () => {
    setRawConfig("page_index_title", "Viejo");
    const { body } = await agentReplies('Te lo enseño.\n<ACTION>{"type":"update_texts","data":{"page_index_title":"Nuevo"}}</ACTION>');
    assert.equal(value("page_index_title"), "Viejo");
    assert.deepEqual(change(body, "page_index_title"), {
      key: "page_index_title",
      label: "Inicio · título",
      before: "Viejo",
      after: "Nuevo",
    });
    assert.ok(!body.reply.includes("<ACTION>"));
    const applied = await applyProposal(body.proposal.id);
    assert.equal(applied.status, 200);
    assert.deepEqual(applied.body.keys, ["page_index_title"]);
    assert.equal(value("page_index_title"), "Nuevo");
    // Applying twice does nothing.
    assert.equal((await applyProposal(body.proposal.id)).status, 409);
  });

  test("discarding writes nothing and cannot be applied afterwards", async () => {
    setRawConfig("page_index_title", "Viejo");
    const { body } = await agentReplies('<ACTION>{"type":"update_texts","data":{"page_index_title":"Nuevo"}}</ACTION>');
    const res = await post(`/api/chat/proposals/${body.proposal.id}/discard`);
    assert.equal(res.status, 200);
    assert.equal((await applyProposal(body.proposal.id)).status, 409);
    assert.equal(value("page_index_title"), "Viejo");
  });

  test("a proposal whose text changed since the preview is refused", async () => {
    setRawConfig("page_index_title", "Viejo");
    const { body } = await agentReplies('<ACTION>{"type":"update_texts","data":{"page_index_title":"Nuevo"}}</ACTION>');
    setRawConfig("page_index_title", "Editado a mano");
    const applied = await applyProposal(body.proposal.id);
    assert.equal(applied.status, 409);
    assert.equal(value("page_index_title"), "Editado a mano");
  });

  test("a newer proposal supersedes an older one", async () => {
    const first = (await agentReplies('<ACTION>{"type":"update_texts","data":{"page_index_title":"A"}}</ACTION>')).body;
    const second = (await agentReplies('<ACTION>{"type":"update_texts","data":{"page_index_title":"B"}}</ACTION>')).body;
    assert.equal((await applyProposal(first.proposal.id)).status, 409);
    assert.equal((await applyProposal(second.proposal.id)).status, 200);
    assert.equal(value("page_index_title"), "B");
  });

  test("a full rewrite that drops most of a long body is flagged, not silently applied", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const { body } = await agentReplies(
      'Te lo enseño.\n<ACTION>{"type":"update_texts","data":{"page_servicios_desc":"Una sola frase."}}</ACTION>',
    );
    assert.equal(change(body, "page_servicios_desc").warning, "replaces_most");
    assert.equal(value("page_servicios_desc"), LONG);
  });

  test("the applied change can be undone in one call, and an old version restored", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const { body } = await agentReplies(
      '<ACTION>{"type":"update_texts","data":{"page_servicios_desc":"Una sola frase."}}</ACTION>',
    );
    const applied = await applyProposal(body.proposal.id);
    assert.equal(value("page_servicios_desc"), "Una sola frase.");

    const undo = await post("/api/site/texts/revert", { batch: applied.body.batch });
    assert.equal(undo.status, 200);
    assert.equal(value("page_servicios_desc"), LONG);

    // The history lists both writes, newest first, with a label.
    const history = await (await fetch(baseUrl + "/api/site/texts/history?key=page_servicios_desc", {
      headers: { "x-panel-token": TOKEN },
    })).json();
    assert.deepEqual(history.revisions.map((r) => r.author), ["revert", "agente"]);
    assert.equal(history.revisions[0].label, "Servicios · texto");
    // Restoring the version before the undo brings the agent's text back.
    const restore = await post("/api/site/texts/revert", { revision_id: history.revisions[0].id });
    assert.equal(restore.status, 200);
    assert.equal(value("page_servicios_desc"), "Una sola frase.");
  });

  test("undo refuses when the text was edited again afterwards", async () => {
    setRawConfig("page_index_title", "Viejo");
    const { body } = await agentReplies('<ACTION>{"type":"update_texts","data":{"page_index_title":"Nuevo"}}</ACTION>');
    const applied = await applyProposal(body.proposal.id);
    await post("/api/site/texts", { page_index_title: "Luego a mano" });
    const undo = await post("/api/site/texts/revert", { batch: applied.body.batch });
    assert.equal(undo.status, 409);
    assert.equal(value("page_index_title"), "Luego a mano");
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
    const { body } = await agentReplies(`<ACTION>${JSON.stringify(action)}</ACTION>`);
    await applyProposal(body.proposal.id);
    const after = value("page_servicios_desc");
    assert.ok(after.includes("## Rotulación"));
    assert.ok(after.endsWith("Los presta un socio tecnológico. [Escríbenos](/contacto)."));
    assert.ok(!after.includes("partner.example"));
  });

  test("two replace_in_text on one key chain into one change", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const a1 = { type: "replace_in_text", data: { key: "page_servicios_desc", find: "## Rotulación", replace: "## Rotulación y cartelería" } };
    const a2 = { type: "replace_in_text", data: { key: "page_servicios_desc", find: "## Rotulación y cartelería", replace: "## Cartelería" } };
    const { body } = await agentReplies(`<ACTION>${JSON.stringify(a1)}</ACTION><ACTION>${JSON.stringify(a2)}</ACTION>`);
    assert.equal(body.proposal.changes.length, 1);
    assert.ok(change(body, "page_servicios_desc").after.includes("## Cartelería\n"));
  });

  test("replace_in_text refuses a passage that is missing or repeated", async () => {
    setRawConfig("page_servicios_desc", LONG);
    for (const find of ["no existe", "Ofrecemos impresión para empresas."]) {
      const action = { type: "replace_in_text", data: { key: "page_servicios_desc", find, replace: "x" } };
      const { body } = await agentReplies(`<ACTION>${JSON.stringify(action)}</ACTION>`);
      assert.equal(body.proposal, null, find);
      assert.ok(body.reply.includes("no cambié nada"), find);
    }
  });

  test("update_servicios_ai rewrites the intro, removes the link and replaces the cards", async () => {
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    const cards = [
      { icon: "shield", title: "Seguridad", text: "Copias y antivirus." },
      { icon: "chart", title: "Informes", text: "Tus datos claros." },
    ];
    const { body } = await agentReplies(
      `<ACTION>${JSON.stringify({ type: "update_servicios_ai", data: { intro: "Lo presta un socio tecnológico.", url: "", cards } })}</ACTION>`,
    );
    await applyProposal(body.proposal.id);
    const saved = JSON.parse(value("servicios_blocks"));
    assert.equal(saved.ai.intro, "Lo presta un socio tecnológico.");
    assert.equal(saved.ai.url, undefined);
    assert.equal(saved.ai.label, undefined);
    assert.deepEqual(saved.ai.cards, cards);
    assert.deepEqual(saved.overview, AI_BLOCK.overview);
  });

  test("update_servicios_ai refuses a non-https link or a card with an unknown icon", async () => {
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    for (const data of [{ url: "http://x.example" }, { cards: [{ icon: "unicorn", title: "x", text: "y" }] }]) {
      const { body } = await agentReplies(`<ACTION>${JSON.stringify({ type: "update_servicios_ai", data })}</ACTION>`);
      assert.equal(body.proposal, null);
      assert.ok(body.reply.includes("⚠️"));
    }
    assert.equal(value("servicios_blocks"), JSON.stringify(AI_BLOCK));
  });

  test("update_servicios_blocks sets the overview icons, or clears the whole value", async () => {
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    let { body } = await agentReplies(
      `<ACTION>${JSON.stringify({ type: "update_servicios_blocks", data: { value: { ...AI_BLOCK, overview: ["printer", "megaphone", "chat"] } } })}</ACTION>`,
    );
    await applyProposal(body.proposal.id);
    assert.deepEqual(JSON.parse(value("servicios_blocks")).overview, ["printer", "megaphone", "chat"]);
    ({ body } = await agentReplies('<ACTION>{"type":"update_servicios_blocks","data":{"value":null}}</ACTION>'));
    await applyProposal(body.proposal.id);
    assert.equal(value("servicios_blocks"), "");
  });

  test("highlights, alt texts and the hours chip are editable; a long hours line is not", async () => {
    const { body } = await agentReplies(
      '<ACTION>{"type":"update_texts","data":{"page_index_highlights":"Rápido\\nCercano","page_quienes_image_alt":"El equipo","biz_hours":"L-V 9:00-18:00"}}</ACTION>',
    );
    assert.deepEqual(body.proposal.changes.map((c) => c.key).sort(), ["biz_hours", "page_index_highlights", "page_quienes_image_alt"]);
    const bad = await agentReplies(`<ACTION>{"type":"update_texts","data":{"biz_hours":"${"x".repeat(60)}"}}</ACTION>`);
    assert.equal(bad.body.proposal, null);
  });

  test("shop titles are only offered to a site with a catalogue", async () => {
    let { body } = await agentReplies('<ACTION>{"type":"update_texts","data":{"shop_destacados_title":"Lo mejor"}}</ACTION>');
    assert.equal(body.proposal, null);
  });

  test("several ACTION blocks in one reply land in one proposal", async () => {
    setRawConfig("page_servicios_desc", LONG);
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    const a1 = { type: "update_servicios_ai", data: { url: "" } };
    const a2 = {
      type: "replace_in_text",
      data: { key: "page_servicios_desc", find: "[su página](https://partner.example/big.html)", replace: "nuestro equipo" },
    };
    const { body } = await agentReplies(`Hecho.\n<ACTION>${JSON.stringify(a1)}</ACTION>\n<ACTION>${JSON.stringify(a2)}</ACTION>`);
    assert.deepEqual(body.proposal.changes.map((c) => c.key).sort(), ["page_servicios_desc", "servicios_blocks"]);
    const applied = await applyProposal(body.proposal.id);
    assert.deepEqual(applied.body.keys.sort(), ["page_servicios_desc", "servicios_blocks"]);
    assert.ok(!value("page_servicios_desc").includes("partner.example"));
    assert.equal(JSON.parse(value("servicios_blocks")).ai.url, undefined);
  });

  test("the agent is shown the current texts, the structured blocks and the preview rule", async () => {
    setRawConfig("page_servicios_desc", LONG);
    setRawConfig("servicios_blocks", JSON.stringify(AI_BLOCK));
    const { calls } = await agentReplies("Hola.");
    const system = JSON.parse(calls[0].opts.body).messages[0].content;
    assert.ok(system.includes("<<<page_servicios_desc\n## Impresión digital"));
    assert.ok(system.includes('"url": "https://partner.example/big.html"'));
    assert.ok(system.includes("replace_in_text"));
    assert.ok(system.includes("update_servicios_blocks"));
    assert.ok(system.includes("vista previa"));
  });

  test("Shoroban, 2026-12-17: «no puedo» plus a page-wiping action proposes nothing", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const { body } = await agentReplies(
      'Lo siento, no puedo modificar el bloque del socio desde aquí.\n<ACTION>{"type":"update_texts","data":{"page_servicios_desc":"Los servicios de IA los prestamos con un socio."}}</ACTION>',
    );
    assert.equal(body.proposal, null);
    assert.ok(body.reply.includes("lo he descartado"));
    assert.equal(value("page_servicios_desc"), LONG);
  });

  test("sections the request did not mention are flagged in the preview", async () => {
    setRawConfig("page_servicios_desc", LONG);
    const stub = stubOpenRouter(() =>
      completion('Te lo enseño.\n<ACTION>{"type":"update_texts","data":{"page_servicios_desc":"Una sola frase."}}</ACTION>'),
    );
    try {
      const body = await (await send("cambia el párrafo de inteligencia artificial")).json();
      const notes = change(body, "page_servicios_desc").notes;
      const sections = notes.find((n) => n.kind === "removed_sections");
      assert.equal(sections.unrequested, true);
      assert.match(sections.text, /Impresión digital, Rotulación/);
    } finally {
      stub.restore();
    }
  });

  test("a free fallback model may talk but proposes no change, and the model is recorded", async () => {
    setRawConfig("page_index_title", "Viejo");
    const stub = stubOpenRouter((call) =>
      call === 1
        ? { ok: false, status: 429, text: async () => "" }
        : completion('Hecho.\n<ACTION>{"type":"update_texts","data":{"page_index_title":"Nuevo"}}</ACTION>'),
    );
    try {
      const body = await (await send("cambia el título")).json();
      assert.equal(body.proposal, null);
      assert.ok(body.reply.includes("modelo de respaldo"));
      assert.notEqual(body.model, "anthropic/claude-haiku-5.5");
      const row = db.prepare("SELECT model FROM chat_history WHERE role = 'assistant' ORDER BY id DESC").get();
      assert.equal(row.model, body.model);
    } finally {
      stub.restore();
    }
  });
});
