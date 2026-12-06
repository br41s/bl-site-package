import { test, describe, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Same throwaway-DB setup as b2b.test.js: DB_PATH before database.js loads,
// no real Eleventy build behind config writes.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-reservations-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-reservations";
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const nodemailer = (await import("nodemailer")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../db/database.js")).default;
const b2bRouter = (await import("./b2b.js")).default;
const { hashPassword } = await import("./b2b.js");
const reservationsRouter = (await import("./reservations.js")).default;

let server;
let baseUrl;
let sent;

before(async () => {
  const app = express();
  // The file makes more checkout requests than the route's limiter allows from
  // one address per minute. Behind a trusted proxy (the real deploy) req.ip is
  // the forwarded client, so the test-mode cases below can present themselves
  // as distinct clients instead of sharing the bucket the earlier tests fill.
  app.set("trust proxy", true);
  app.use(express.json());
  app.use("/api/b2b", b2bRouter);
  app.use("/api/reservations", reservationsRouter);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  // Captures what src/mail/mailer.js would send, instead of opening SMTP.
  mock.method(nodemailer, "createTransport", () => ({
    sendMail: async (message) => {
      sent.push(message);
    },
  }));
});

after(() => {
  mock.restoreAll();
  server?.close();
});

function setConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(key, value);
}

beforeEach(() => {
  sent = [];
  db.exec(`
    DELETE FROM products; DELETE FROM b2b_accounts; DELETE FROM reservations;
    DELETE FROM reservation_items; DELETE FROM config;
  `);
  db.prepare(
    "INSERT INTO products (sku, slug, name, category, price_cents, stock_qty) VALUES ('A1', 'p-a1', 'Cuaderno', 'Cuadernos', 1210, 5)",
  ).run();
  setConfig("company_name", "Papelería Test");
  setConfig("smtp_host", "smtp.example.com");
  setConfig("smtp_user", "web@example.com");
  setConfig("smtp_pass", "secret");
  setConfig("notify_email", "tienda@example.com");
  setConfig("b2b_enabled", "1");
  setConfig("b2b_default_discount_pct", "0");
});

function reserve(headers = {}, extra = { accept_terms: true }) {
  return fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      customer_name: "Ana",
      customer_email: "ana@cliente.es",
      address: "CALLE ALCALA 50",
      postal_code: "28014",
      city: "Madrid",
      items: [{ sku: "A1", quantity: 2 }],
      ...extra,
    }),
  }).then(async (res) => ({ status: res.status, body: await res.json() }));
}

const customerEmail = () => sent.find((m) => m.to === "ana@cliente.es");
const ownerEmail = () => sent.find((m) => m.to === "tienda@example.com");

describe("payment instructions", () => {
  test("a retail reservation gets the bank details, its total and its number as reference", async () => {
    setConfig("bank_holder", "Papelería Test S.L.");
    setConfig("bank_iban", "ES4301824731840201605267");
    setConfig("bank_bic", "bbvaesmmxxx");
    const { status, body } = await reserve();
    assert.equal(status, 201);
    assert.deepEqual(body.payment, {
      method: "transfer",
      holder: "Papelería Test S.L.",
      iban: "ES43 0182 4731 8402 0160 5267",
      bic: "BBVAESMMXXX",
      reference: `Reserva ${body.id}`,
      amount_cents: 2420,
    });

    const mail = customerEmail();
    assert.ok(mail, "the customer gets a confirmation");
    assert.match(mail.subject, new RegExp(`nº ${body.id}`));
    assert.match(mail.text, /ES43 0182 4731 8402 0160 5267/);
    assert.match(mail.text, /24\.20 €/);
    assert.match(mail.text, new RegExp(`Concepto: Reserva ${body.id}`));
    assert.match(ownerEmail().text, /Pago: por transferencia/);
    const row = db.prepare("SELECT status FROM reservations WHERE id = ?").get(body.id);
    assert.equal(row.status, "awaiting_payment");
  });

  test("only a transfer reservation starts as awaiting payment, and the panel can confirm it", async () => {
    const plain = await reserve();
    assert.equal(db.prepare("SELECT status FROM reservations WHERE id = ?").get(plain.body.id).status, "pending");

    setConfig("bank_iban", "ES4301824731840201605267");
    const { body } = await reserve();
    const jwt = (await import("jsonwebtoken")).default;
    const res = await fetch(`${baseUrl}/api/reservations/${body.id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${jwt.sign({ role: "admin" }, process.env.JWT_SECRET)}`,
      },
      body: JSON.stringify({ status: "confirmed" }),
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, "confirmed");
  });

  test("a business account never sees the IBAN and is told it pays as usual", async () => {
    setConfig("bank_iban", "ES4301824731840201605267");
    db.prepare(
      "INSERT INTO b2b_accounts (company_name, email, password_hash) VALUES ('ACME S.L.', 'compras@acme.es', ?)",
    ).run(hashPassword("secreto-123"));
    const login = await fetch(`${baseUrl}/api/b2b/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "compras@acme.es", password: "secreto-123" }),
    });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];

    const { body } = await reserve({ Cookie: cookie });
    assert.equal(body.b2b, true);
    assert.deepEqual(body.payment, { method: "usual" });
    assert.doesNotMatch(customerEmail().text, /IBAN|ES43/);
    assert.match(customerEmail().text, /forma de pago habitual/);
    assert.equal(db.prepare("SELECT status FROM reservations WHERE id = ?").get(body.id).status, "pending");
  });

  test("with no IBAN set, nothing changes but the customer still gets a confirmation", async () => {
    const { body } = await reserve();
    assert.equal(body.payment, null);
    assert.doesNotMatch(customerEmail().text, /transferencia/);
    assert.match(customerEmail().text, /confirmar la entrega/);
  });

  test("without SMTP the reservation still goes through and nothing is sent", async () => {
    db.prepare("DELETE FROM config WHERE key LIKE 'smtp_%'").run();
    setConfig("bank_iban", "ES4301824731840201605267");
    const { status, body } = await reserve();
    assert.equal(status, 201);
    assert.equal(body.payment.method, "transfer");
    assert.equal(sent.length, 0);
  });
});

describe("terms acceptance", () => {
  test("an order without accepted terms is refused and nothing is stored", async () => {
    const before = db.prepare("SELECT COUNT(*) AS n FROM reservations").get().n;
    for (const extra of [{}, { accept_terms: "true" }, { accept_terms: false }]) {
      const { status, body } = await reserve({}, extra);
      assert.equal(status, 400);
      assert.match(body.error, /condiciones de venta/);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM reservations").get().n, before);
  });

  test("an accepted order records when the terms were accepted", async () => {
    const { status, body } = await reserve();
    assert.equal(status, 201);
    const row = db.prepare("SELECT terms_accepted_at FROM reservations WHERE id = ?").get(body.id);
    assert.ok(row.terms_accepted_at, "terms_accepted_at should be set");
  });
});

describe("Test mode", () => {
  const token = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);
  const authHeaders = (ip) => ({ Authorization: `Bearer ${token}`, "X-Forwarded-For": ip });
  const reservationCount = () => db.prepare("SELECT COUNT(*) AS n FROM reservations").get().n;
  const itemCount = () => db.prepare("SELECT COUNT(*) AS n FROM reservation_items").get().n;

  test("proves the order without keeping it and mails only the owner", async () => {
    const { status, body } = await reserve(authHeaders("203.0.113.10"), { accept_terms: true, test: true });

    assert.equal(status, 200);
    assert.equal(body.success, true);
    assert.equal(body.test, true);
    assert.equal(body.persisted, true);
    assert.equal(body.total_cents, 2420);
    assert.deepEqual(body.owner_email, { sent: true, error: null });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "tienda@example.com");
    assert.match(sent[0].subject, /^TEST: el sistema de pedidos funciona/);
    assert.ok(!sent.some((m) => m.to === "ana@cliente.es"));
    assert.equal(reservationCount(), 0);
    assert.equal(itemCount(), 0);
  });

  test("refuses a card test order before it can reach MONEI", async () => {
    const { status, body } = await reserve(authHeaders("203.0.113.11"), {
      accept_terms: true,
      test: true,
      payment_method: "card",
    });

    assert.equal(status, 400);
    assert.equal(body.error, "test_mode_no_card");
    assert.equal(sent.length, 0);
    assert.equal(reservationCount(), 0);
  });

  test("rejects test mode without a panel session", async () => {
    const { status, body } = await reserve({ "X-Forwarded-For": "203.0.113.12" }, { accept_terms: true, test: true });

    assert.equal(status, 401);
    assert.equal(body.error, "test_mode_requires_auth");
    assert.equal(reservationCount(), 0);
    assert.equal(itemCount(), 0);
  });

  test("a test order does not consume the next real reservation number", async () => {
    db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('reservations', 'reservation_items')").run();

    const headers = authHeaders("203.0.113.13");
    const testOrder = await reserve(headers, { accept_terms: true, test: true });
    assert.equal(testOrder.body.test, true);
    assert.equal(testOrder.body.persisted, true);

    const real = await reserve(headers);
    assert.equal(real.status, 201);
    assert.equal(real.body.id, 1);
  });
});
