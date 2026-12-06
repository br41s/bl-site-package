import { test, describe, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-contact-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-contact";

const express = (await import("express")).default;
const nodemailer = (await import("nodemailer")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const contactRouter = (await import("./contact.js")).default;

function setRawConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(key, value);
}

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/contact", contactRouter);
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
  db.prepare("DELETE FROM contact_messages").run();
});

function post(body, headers = {}) {
  return fetch(baseUrl + "/api/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const VALID_BODY = { name: "Ada", email: "ada@example.com", message: "Hola" };

describe("POST /api/contact — Turnstile", () => {
  test("submits fine with no token when Turnstile isn't configured", async () => {
    const res = await post(VALID_BODY);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).success, true);
  });

  test("rejects a missing token once Turnstile is configured", async () => {
    setRawConfig("turnstile_site_key", "site-key");
    setRawConfig("turnstile_secret_key", "secret-key");

    const res = await post(VALID_BODY);
    assert.equal(res.status, 400);
  });

  test("rejects a token Cloudflare doesn't verify", async () => {
    setRawConfig("turnstile_site_key", "site-key");
    setRawConfig("turnstile_secret_key", "secret-key");
    const realFetch = globalThis.fetch;
    const fetchMock = mock.method(globalThis, "fetch", async (url, opts) => {
      if (typeof url === "string" && url.includes("challenges.cloudflare.com")) {
        return { json: async () => ({ success: false }) };
      }
      return realFetch(url, opts);
    });

    const res = await post({ ...VALID_BODY, turnstile_token: "bad-token" });
    assert.equal(res.status, 400);

    fetchMock.mock.restore();
  });

  test("accepts a token Cloudflare verifies", async () => {
    setRawConfig("turnstile_site_key", "site-key");
    setRawConfig("turnstile_secret_key", "secret-key");
    const realFetch = globalThis.fetch;
    const fetchMock = mock.method(globalThis, "fetch", async (url, opts) => {
      if (typeof url === "string" && url.includes("challenges.cloudflare.com")) {
        return { json: async () => ({ success: true }) };
      }
      return realFetch(url, opts);
    });

    const res = await post({ ...VALID_BODY, turnstile_token: "good-token" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).success, true);

    fetchMock.mock.restore();
  });
});

describe("DELETE /api/contact/:id — erasure from the panel", () => {
  async function del(id, auth = true) {
    const jwt = (await import("jsonwebtoken")).default;
    return fetch(`${baseUrl}/api/contact/${id}`, {
      method: "DELETE",
      headers: auth ? { Authorization: `Bearer ${jwt.sign({ role: "admin" }, process.env.JWT_SECRET)}` } : {},
    });
  }
  const insert = () =>
    db
      .prepare("INSERT INTO contact_messages (name, email, message) VALUES ('Ana', 'ana@example.com', 'Hola')")
      .run().lastInsertRowid;

  test("deletes the message", async () => {
    const id = insert();
    const res = await del(id);
    assert.equal(res.status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM contact_messages WHERE id = ?").get(id).n, 0);
  });

  test("needs the panel session", async () => {
    const id = insert();
    assert.equal((await del(id, false)).status, 401);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM contact_messages WHERE id = ?").get(id).n, 1);
  });

  test("404 for a message that does not exist, 400 for a bad id", async () => {
    assert.equal((await del(999999)).status, 404);
    assert.equal((await del("abc")).status, 400);
  });
});

describe("POST /api/contact — test mode", () => {
  let sent;
  let authHeader;
  let transportMock;

  before(() => {
    authHeader = `Bearer ${jwt.sign({ role: "admin" }, process.env.JWT_SECRET)}`;
    // Captures what src/mail/mailer.js would send, instead of opening SMTP.
    transportMock = mock.method(nodemailer, "createTransport", () => ({
      sendMail: async (message) => {
        sent.push(message);
      },
    }));
  });

  after(() => transportMock?.mock.restore());

  beforeEach(() => {
    sent = [];
    setRawConfig("smtp_host", "smtp.example.com");
    setRawConfig("smtp_user", "web@example.com");
    setRawConfig("smtp_pass", "secret");
    setRawConfig("notify_email", "owner@example.com");
    setRawConfig("company_name", "Papelería Test");
  });

  const count = () =>
    db.prepare("SELECT COUNT(*) AS n FROM contact_messages").get().n;

  test("proves the write and mails only the owner", async () => {
    setRawConfig("turnstile_site_key", "site-key");
    setRawConfig("turnstile_secret_key", "secret-key");
    const realFetch = globalThis.fetch;
    const cloudflareCalls = [];
    const fetchMock = mock.method(globalThis, "fetch", async (url, opts) => {
      if (typeof url === "string" && url.includes("challenges.cloudflare.com")) {
        cloudflareCalls.push(url);
        return { json: async () => ({ success: false }) };
      }
      return realFetch(url, opts);
    });

    try {
      const res = await post({ ...VALID_BODY, test: true }, { Authorization: authHeader });
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.deepEqual(body, {
        success: true,
        test: true,
        persisted: true,
        owner_email: { sent: true, error: null },
      });
      assert.equal(sent.length, 1);
      assert.equal(sent[0].to, "owner@example.com");
      assert.match(sent[0].subject, /^TEST: el formulario funciona/);
      assert.ok(!sent.some((m) => m.to === VALID_BODY.email));
      assert.equal(count(), 0);
      assert.deepEqual(cloudflareCalls, []);
    } finally {
      fetchMock.mock.restore();
    }
  });

  test("rejects test mode without a panel session", async () => {
    const res = await post({ ...VALID_BODY, test: true });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error, "test_mode_requires_auth");
    assert.equal(count(), 0);
    assert.equal(sent.length, 0);
  });

  test("rejects a token signed by another secret", async () => {
    const other = jwt.sign({ role: "admin" }, "another-secret");
    const res = await post(
      { ...VALID_BODY, test: true },
      { Authorization: `Bearer ${other}` },
    );
    assert.equal(res.status, 401);
    assert.equal(count(), 0);
    assert.equal(sent.length, 0);
  });

  test("reports smtp_not_configured instead of failing", async () => {
    db.prepare("DELETE FROM config WHERE key LIKE 'smtp_%'").run();

    const res = await post({ ...VALID_BODY, test: true }, { Authorization: authHeader });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.persisted, true);
    assert.deepEqual(body.owner_email, { sent: false, error: "smtp_not_configured" });
    assert.equal(sent.length, 0);
  });

  test('a string "true" is not test mode (strict boolean)', async () => {
    const res = await post({ ...VALID_BODY, test: "true" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).success, true);
    assert.equal(count(), 1);
    assert.ok(sent.every((m) => !m.subject.startsWith("TEST:")));
  });

  test("skips the spam gate for an authenticated test", async () => {
    const res = await post(
      { ...VALID_BODY, test: true, website: "http://spam.example" },
      { Authorization: authHeader },
    );
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.persisted, true);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /^TEST:/);
    assert.equal(count(), 0);
  });
});
