import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time and refuses to start if it lands
// in a served directory, so point it at a throwaway dir before anything that
// imports it is loaded.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-notices-api-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-notices";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const router = (await import("./notices.js")).default;

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/site/notices", router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server?.close();
  db.close();
});

beforeEach(() => db.prepare("DELETE FROM site_notices").run());

function api(path, options = {}) {
  return fetch(`${baseUrl}/api/site/notices${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.auth === false ? {} : { Authorization: `Bearer ${TOKEN}` }),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
}

function validNotice(overrides = {}) {
  return {
    key: "chat_asistente_activo",
    level: "success",
    title: "Tu asistente de chat ya está activo",
    text: "Los visitantes pueden escribirte desde la web.",
    ...overrides,
  };
}

function postNotice(overrides = {}) {
  return api("/", { method: "POST", body: validNotice(overrides) });
}

describe("notices API — access", () => {
  test("every route refuses a request with no token", async () => {
    const post = await api("/", { method: "POST", body: validNotice(), auth: false });
    assert.equal(post.status, 401);

    const list = await api("/", { auth: false });
    assert.equal(list.status, 401);

    const dismiss = await api("/chat_asistente_activo/dismiss", {
      method: "POST",
      auth: false,
    });
    assert.equal(dismiss.status, 401);
  });
});

describe("notices API — creating and listing", () => {
  test("POST creates a notice and GET lists it with every stored field", async () => {
    const res = await postNotice();
    assert.equal(res.status, 200);
    const created = await res.json();
    assert.equal(created.success, true);
    assert.equal(created.changed, true);
    assert.equal(created.notice.key, "chat_asistente_activo");
    assert.equal(created.notice.level, "success");
    assert.equal(created.notice.title, "Tu asistente de chat ya está activo");
    assert.equal(created.notice.text, "Los visitantes pueden escribirte desde la web.");
    assert.equal(created.notice.link, null);
    assert.ok(created.notice.created_at);
    assert.ok(created.notice.updated_at);
    assert.equal(created.notice.dismissed_at, null);

    const list = await api("/");
    assert.equal(list.status, 200);
    const { notices } = await list.json();
    assert.equal(notices.length, 1);
    assert.deepEqual(notices[0], created.notice);
    assert.deepEqual(Object.keys(notices[0]).sort(), [
      "created_at",
      "dismissed_at",
      "key",
      "level",
      "link",
      "text",
      "title",
      "updated_at",
    ]);
  });

  test("POST with identical content is a no-op: changed:false and updated_at untouched", async () => {
    const first = await (await postNotice()).json();
    // A fixed old timestamp so a touched updated_at would be visibly different,
    // not merely equal because both writes landed in the same second.
    db.prepare("UPDATE site_notices SET updated_at = '2020-01-01 00:00:00' WHERE key = ?").run(
      first.notice.key,
    );

    const again = await postNotice();
    assert.equal(again.status, 200);
    const body = await again.json();
    assert.equal(body.success, true);
    assert.equal(body.changed, false);
    assert.equal(body.notice.updated_at, "2020-01-01 00:00:00");
    assert.equal(body.notice.created_at, first.notice.created_at);
  });

  test("POST with different content updates the row and reports changed:true", async () => {
    await postNotice();

    const res = await postNotice({ text: "Texto nuevo del aviso." });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.changed, true);
    assert.equal(body.notice.text, "Texto nuevo del aviso.");

    const { notices } = await (await api("/")).json();
    assert.equal(notices.length, 1);
    assert.equal(notices[0].text, "Texto nuevo del aviso.");
  });

  test("GET orders the most recently updated first", async () => {
    // Keys chosen so alphabetical order disagrees with update order, and
    // timestamps set explicitly so the two inserts cannot tie on the same second.
    await postNotice({ key: "zulu", text: "primero" });
    await postNotice({ key: "alfa", text: "segundo" });
    db.prepare("UPDATE site_notices SET updated_at = '2020-01-01 00:00:00' WHERE key = 'zulu'").run();
    db.prepare("UPDATE site_notices SET updated_at = '2020-01-01 00:00:01' WHERE key = 'alfa'").run();

    // Updating zulu's text makes it the most recently updated.
    const res = await postNotice({ key: "zulu", text: "actualizado" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).changed, true);

    const { notices } = await (await api("/")).json();
    assert.deepEqual(
      notices.map((n) => n.key),
      ["zulu", "alfa"],
    );
  });
});

describe("notices API — dismissing", () => {
  test("a dismissed notice disappears, a retry keeps it hidden, changed content shows it again", async () => {
    await postNotice();

    const dismiss = await api("/chat_asistente_activo/dismiss", { method: "POST" });
    assert.equal(dismiss.status, 200);
    assert.equal((await dismiss.json()).success, true);

    assert.equal((await (await api("/")).json()).notices.length, 0);

    // Retry with identical content: no-op, stays dismissed.
    const retry = await postNotice();
    assert.equal(retry.status, 200);
    const retryBody = await retry.json();
    assert.equal(retryBody.changed, false);
    assert.ok(retryBody.notice.dismissed_at);
    assert.equal((await (await api("/")).json()).notices.length, 0);

    // Changed content clears dismissed_at and is shown again.
    const changed = await postNotice({ text: "Noticia nueva que sí debe verse." });
    assert.equal(changed.status, 200);
    const changedBody = await changed.json();
    assert.equal(changedBody.changed, true);
    assert.equal(changedBody.notice.dismissed_at, null);

    const { notices } = await (await api("/")).json();
    assert.equal(notices.length, 1);
    assert.equal(notices[0].text, "Noticia nueva que sí debe verse.");
    assert.equal(notices[0].dismissed_at, null);
  });

  test("dismissing an already dismissed notice keeps its original timestamp", async () => {
    await postNotice();
    await api("/chat_asistente_activo/dismiss", { method: "POST" });
    db.prepare("UPDATE site_notices SET dismissed_at = '2020-02-02 02:02:02' WHERE key = ?").run(
      "chat_asistente_activo",
    );

    const again = await api("/chat_asistente_activo/dismiss", { method: "POST" });
    assert.equal(again.status, 200);

    const row = db
      .prepare("SELECT dismissed_at FROM site_notices WHERE key = ?")
      .get("chat_asistente_activo");
    assert.equal(row.dismissed_at, "2020-02-02 02:02:02");
  });

  test("dismissing an unknown key answers 404", async () => {
    const res = await api("/no_existe/dismiss", { method: "POST" });
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error, "not_found");
  });
});

describe("notices API — validation", () => {
  async function expectInvalid(overrides) {
    const res = await postNotice(overrides);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "invalid_body");
    assert.equal(typeof body.message, "string");
    assert.ok(body.message.length > 0);
    return body;
  }

  test("bad key is rejected", async () => {
    await expectInvalid({ key: "Has Space" });
    await expectInvalid({ key: "" });
    await expectInvalid({ key: "k".repeat(65) });
  });

  test("bad level is rejected", async () => {
    await expectInvalid({ level: "error" });
  });

  test("empty or overlong title is rejected", async () => {
    await expectInvalid({ title: "" });
    await expectInvalid({ title: "   " });
    await expectInvalid({ title: "t".repeat(121) });
  });

  test("overlong text is rejected", async () => {
    await expectInvalid({ text: "x".repeat(1001) });
  });

  test("empty text is rejected", async () => {
    await expectInvalid({ text: "" });
  });

  test("non-https or malformed links are rejected", async () => {
    await expectInvalid({ link: "http://example.com" });
    await expectInvalid({ link: "javascript:alert(1)" });
    await expectInvalid({ link: "/relative" });
  });

  test("nothing is stored when validation fails", async () => {
    await postNotice({ key: "Has Space" });
    await postNotice({ link: "http://example.com" });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM site_notices").get().n, 0);
  });

  test("a valid https link is stored and returned verbatim", async () => {
    const link = "https://example.com/conectar?o=abc";
    const res = await postNotice({ link });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.notice.link, link);

    const { notices } = await (await api("/")).json();
    assert.equal(notices[0].link, link);
  });

  test("null and empty-string links mean no link", async () => {
    const withNull = await (await postNotice({ link: null })).json();
    assert.equal(withNull.notice.link, null);

    const withEmpty = await (await postNotice({ link: "" })).json();
    assert.equal(withEmpty.notice.link, null);
    assert.equal(withEmpty.changed, false);
  });
});
