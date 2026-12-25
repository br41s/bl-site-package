import { test, describe, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time and refuses to start if it lands
// in a served directory, so point it at a throwaway dir before anything that
// imports it is loaded.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-api-")), "app.db");
process.env.JWT_SECRET = "test-secret-for-site-status";
// Same for UPLOADS_DIR (src/media/uploads-dir.js): the logo tests write files.
process.env.UPLOADS_DIR = mkdtempSync(join(tmpdir(), "bl-site-uploads-"));
// Write routes schedule a real Eleventy build 400ms later (src/build/rebuild.js);
// this suite is about the API, not the site it regenerates.
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const nodemailer = (await import("nodemailer")).default;
const db = (await import("../db/database.js")).default;
const siteRouter = (await import("./site.js")).default;
const knowledgeRouter = (await import("./knowledge.js")).default;
const { _resetLastContactEmail, recordContactEmailResult } = await import(
  "../mail/mailer.js"
);

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

// Direct writes, not setConfig(): setConfig calls scheduleRebuild(), which
// would kick off a real Eleventy build in the middle of the test run.
function setRawConfig(key, value) {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(
    key,
    value,
  );
}

function configureSmtp() {
  setRawConfig("smtp_host", "smtp.example.com");
  setRawConfig("smtp_user", "user@example.com");
  setRawConfig("smtp_pass", "secret");
  setRawConfig("notify_email", "owner@example.com");
}

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/site", siteRouter);
  app.use("/api/knowledge", knowledgeRouter);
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
  db.prepare("DELETE FROM articles").run();
  _resetLastContactEmail();
});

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

describe("GET /api/site/status", () => {
  test("rejects an unauthenticated caller", async () => {
    const res = await call("GET", "/api/site/status");
    assert.equal(res.status, 401);
  });

  test("rejects an invalid token", async () => {
    const res = await call("GET", "/api/site/status", { token: "not-a-jwt" });
    assert.equal(res.status, 401);
  });

  test("reports the package version and the full documented shape", async () => {
    const res = await call("GET", "/api/site/status", { token: TOKEN });
    assert.equal(res.status, 200);
    const body = await res.json();

    const pkg = JSON.parse(
      await (await import("node:fs/promises")).readFile(
        new URL("../../package.json", import.meta.url),
        "utf8",
      ),
    );
    assert.equal(body.version, pkg.version);
    assert.deepEqual(Object.keys(body).sort(), [
      "built_at",
      "last_build_ok",
      "last_contact_email",
      "last_visitor_email",
      "notify_email_configured",
      "posts",
      "smtp_configured",
      "smtp_relayed",
      "test_mode",
      "turnstile_configured",
      "version",
    ]);
  });

  test("advertises the maintenance test mode", async () => {
    const body = await (await call("GET", "/api/site/status", { token: TOKEN })).json();
    assert.equal(body.test_mode, true);
  });

  test("mail booleans are false on an unconfigured instance", async () => {
    const body = await (await call("GET", "/api/site/status", { token: TOKEN })).json();
    assert.equal(body.smtp_configured, false);
    assert.equal(body.notify_email_configured, false);
    assert.equal(body.turnstile_configured, false);
  });

  test("turnstile_configured flips once both keys are set, without leaking them", async () => {
    setRawConfig("turnstile_site_key", "1x00000000000000000000AA");
    setRawConfig("turnstile_secret_key", "1x0000000000000000000000000000000AA");
    const res = await call("GET", "/api/site/status", { token: TOKEN });
    const raw = await res.text();

    assert.equal(JSON.parse(raw).turnstile_configured, true);
    assert.ok(!raw.includes("1x0000000000000000000000000000000AA"));
  });

  test("mail booleans flip once configured, without leaking the values", async () => {
    configureSmtp();
    const res = await call("GET", "/api/site/status", { token: TOKEN });
    const raw = await res.text();

    assert.deepEqual(JSON.parse(raw).smtp_configured, true);
    assert.deepEqual(JSON.parse(raw).notify_email_configured, true);
    // The credentials and the recipient are in the same table as the panel
    // password; this endpoint must report presence and nothing else.
    for (const secret of [
      "smtp.example.com",
      "user@example.com",
      "secret",
      "owner@example.com",
    ]) {
      assert.ok(!raw.includes(secret), `status leaked ${secret}`);
    }
  });

  test("counts posts by status", async () => {
    const insert = db.prepare(
      "INSERT INTO articles (title, slug, content, status) VALUES (?, ?, ?, ?)",
    );
    insert.run("A", "a", "x", "published");
    insert.run("B", "b", "x", "published");
    insert.run("C", "c", "x", "draft");

    const body = await (await call("GET", "/api/site/status", { token: TOKEN })).json();
    assert.deepEqual(body.posts, { published: 2, draft: 1 });
  });

  test("post counts are zero, not undefined, on an empty blog", async () => {
    const body = await (await call("GET", "/api/site/status", { token: TOKEN })).json();
    assert.deepEqual(body.posts, { published: 0, draft: 0 });
  });

  test("surfaces the last contact-form e-mail outcome as class-only", async () => {
    const err = new Error("535 auth failed for user@example.com");
    err.code = "EAUTH";
    recordContactEmailResult(false, err);

    const res = await call("GET", "/api/site/status", { token: TOKEN });
    const raw = await res.text();
    assert.equal(JSON.parse(raw).last_contact_email.ok, false);
    assert.equal(JSON.parse(raw).last_contact_email.error, "EAUTH");
    assert.ok(!raw.includes("535 auth failed"));
  });
});

describe("POST /api/site/notify", () => {
  test("rejects an unauthenticated caller", async () => {
    const res = await call("POST", "/api/site/notify", {
      body: { subject: "s", body_markdown: "b" },
    });
    assert.equal(res.status, 401);
  });

  test("requires subject and body_markdown", async () => {
    for (const body of [{}, { subject: "s" }, { body_markdown: "b" }, { subject: " ", body_markdown: "b" }]) {
      const res = await call("POST", "/api/site/notify", { token: TOKEN, body });
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
      assert.equal((await res.json()).error, "invalid_body");
    }
  });

  test("rejects an oversized subject", async () => {
    const res = await call("POST", "/api/site/notify", {
      token: TOKEN,
      body: { subject: "x".repeat(201), body_markdown: "b" },
    });
    assert.equal(res.status, 400);
  });

  test("answers smtp_not_configured when the instance cannot send", async () => {
    const res = await call("POST", "/api/site/notify", {
      token: TOKEN,
      body: { subject: "Informe mensual", body_markdown: "# Todo bien" },
    });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, "smtp_not_configured");
  });

  test("notify_email alone is not enough to attempt a send", async () => {
    setRawConfig("notify_email", "owner@example.com");
    const res = await call("POST", "/api/site/notify", {
      token: TOKEN,
      body: { subject: "s", body_markdown: "b" },
    });
    assert.equal(res.status, 503);
  });
});

describe("POST /api/site/texts — appearance fields", () => {
  test("rejects an accent_color that isn't a 6-digit hex", async () => {
    for (const bad of ["red", "#fff", "#12345g", "javascript:alert(1)", "#fff}</style><script>x"]) {
      const res = await call("POST", "/api/site/texts", {
        token: TOKEN,
        body: { accent_color: bad },
      });
      assert.equal(res.status, 400, `expected 400 for ${bad}`);
    }
  });

  test("accepts a valid hex accent_color", async () => {
    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { accent_color: "#2563eb" },
    });
    assert.equal(res.status, 200);
  });

  test("rejects values outside the fixed option sets", async () => {
    const cases = [
      { radius_style: "circle" },
      { theme_default: "system" },
      { hero_density: "huge" },
    ];
    for (const body of cases) {
      const res = await call("POST", "/api/site/texts", { token: TOKEN, body });
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
    }
  });

  test("accepts each option's allowed values, including empty string to reset", async () => {
    const cases = [
      { radius_style: "sharp" },
      { radius_style: "rounded" },
      { radius_style: "" },
      { theme_default: "dark" },
      { hero_density: "compact" },
    ];
    for (const body of cases) {
      const res = await call("POST", "/api/site/texts", { token: TOKEN, body });
      assert.equal(res.status, 200, `expected 200 for ${JSON.stringify(body)}`);
    }
  });
});

describe("POST /api/site/texts — bank details", () => {
  const stored = (key) => db.prepare("SELECT value FROM config WHERE key = ?").get(key)?.value;

  test("saves a valid IBAN and BIC, and an empty IBAN switches transfer off", async () => {
    const ok = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { bank_holder: "ACME S.L.", bank_iban: "ES4301824731840201605267", bank_bic: "BBVAESMMXXX" },
    });
    assert.equal(ok.status, 200);
    assert.equal(stored("bank_iban"), "ES4301824731840201605267");
    const off = await call("POST", "/api/site/texts", { token: TOKEN, body: { bank_iban: "" } });
    assert.equal(off.status, 200);
    assert.equal(stored("bank_iban"), "");
  });

  test("a bad IBAN or BIC is refused and nothing sent with it is written", async () => {
    setRawConfig("bank_holder", "Antes S.L.");
    setRawConfig("bank_iban", "ES4301824731840201605267");
    for (const body of [
      { bank_holder: "Después S.L.", bank_iban: "ES4301824731840201605268" },
      { bank_holder: "Después S.L.", bank_iban: "ES9121000418450200051332", bank_bic: "BBVA" },
    ]) {
      const res = await call("POST", "/api/site/texts", { token: TOKEN, body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(stored("bank_holder"), "Antes S.L.");
    assert.equal(stored("bank_iban"), "ES4301824731840201605267");
  });
});

describe("POST /api/site/texts — google_site_verification", () => {
  test("accepts a Search Console token and an empty reset", async () => {
    for (const v of ["4_KxTpT87f6_rDPfVceMALCcv1wKuAqYF6990TjBdg8", ""]) {
      const res = await call("POST", "/api/site/texts", { token: TOKEN, body: { google_site_verification: v } });
      assert.equal(res.status, 200, JSON.stringify(v));
    }
  });

  test("refuses anything that could break out of the meta attribute", async () => {
    for (const bad of ['abc" /><script>x', '<meta name="google-site-verification" content="abc" />', "a b"]) {
      const res = await call("POST", "/api/site/texts", { token: TOKEN, body: { google_site_verification: bad } });
      assert.equal(res.status, 400, bad);
    }
  });
});

describe("GET /api/site/models — upstream deadline", () => {
  // Stub only OpenRouter; the test's own call to the local server has to go
  // through the real fetch.
  function stubOpenRouter(handler) {
    const realFetch = globalThis.fetch;
    const calls = [];
    const fetchMock = mock.method(globalThis, "fetch", async (url, opts) => {
      if (typeof url === "string" && url.includes("openrouter.ai")) {
        calls.push({ url, opts });
        return handler(opts);
      }
      return realFetch(url, opts);
    });
    return { calls, restore: () => fetchMock.mock.restore() };
  }

  test("carries an abort signal, so the model picker can't block forever", async () => {
    const stub = stubOpenRouter(() => ({ json: async () => ({ data: [] }) }));

    const res = await call("GET", "/api/site/models", { token: TOKEN });
    assert.equal(res.status, 200);
    assert.equal(stub.calls.length, 1);
    assert.ok(stub.calls[0].opts.signal instanceof AbortSignal);

    stub.restore();
  });

  test("answers instead of hanging when OpenRouter never responds", async () => {
    const stub = stubOpenRouter(() => {
      throw new DOMException("The operation timed out", "TimeoutError");
    });

    const res = await call("GET", "/api/site/models", { token: TOKEN });
    const body = await res.json();

    assert.equal(res.status, 500);
    assert.deepEqual(body.models, []);

    stub.restore();
  });
});

describe("POST /api/site/notify — operator copy", () => {
  let sent;
  let transportMock;

  before(() => {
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
    configureSmtp();
  });

  test("bccs the operator when OPERATOR_EMAIL is set", async () => {
    const previous = process.env.OPERATOR_EMAIL;
    process.env.OPERATOR_EMAIL = " ops@biglobster.example ";
    try {
      const res = await call("POST", "/api/site/notify", {
        token: TOKEN,
        body: { subject: "Informe", body_markdown: "# Todo bien", operator_copy: true },
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { success: true, operator_copied: true });
      assert.equal(sent.length, 1);
      assert.equal(sent[0].bcc, "ops@biglobster.example");
    } finally {
      if (previous === undefined) delete process.env.OPERATOR_EMAIL;
      else process.env.OPERATOR_EMAIL = previous;
    }
  });

  test("adds no blind copy without OPERATOR_EMAIL", async () => {
    const previous = process.env.OPERATOR_EMAIL;
    delete process.env.OPERATOR_EMAIL;
    try {
      const res = await call("POST", "/api/site/notify", {
        token: TOKEN,
        body: { subject: "Informe", body_markdown: "# Todo bien", operator_copy: true },
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { success: true, operator_copied: false });
      assert.equal(sent.length, 1);
      assert.equal(sent[0].bcc, undefined);
    } finally {
      if (previous === undefined) delete process.env.OPERATOR_EMAIL;
      else process.env.OPERATOR_EMAIL = previous;
    }
  });
});

// Runs last on purpose: the limiter's bucket is process-wide and keyed by
// route + IP, so exhausting it would 429 every later /notify test.
describe("POST /api/site/notify — rate limit", () => {
  test("caps a burst from one caller", async () => {
    let last;
    for (let i = 0; i < 12; i++) {
      last = await call("POST", "/api/site/notify", {
        token: TOKEN,
        body: { subject: "s", body_markdown: "b" },
      });
      await last.text();
    }
    assert.equal(last.status, 429);
  });
});

describe("POST /api/site/logo", () => {
  const uploads = process.env.UPLOADS_DIR;

  beforeEach(() => {
    for (const name of readdirSync(uploads)) rmSync(join(uploads, name));
  });

  function uploadLogo(bytes, type) {
    const form = new FormData();
    form.append("logo", new Blob([bytes], { type }), "logo");
    return fetch(baseUrl + "/api/site/logo", {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}` },
      body: form,
    });
  }

  function logoExt() {
    return db.prepare("SELECT value FROM config WHERE key = 'logo_ext'").get()
      ?.value;
  }

  test("an oversized upload leaves the live logo in place", async () => {
    const live = Buffer.from("current logo bytes");
    assert.equal((await uploadLogo(live, "image/png")).status, 200);

    // multer aborts mid-stream past 2 MiB and removes what it wrote. With a
    // fixed filename that was logo.png itself: the site's logo 404'd while
    // logo_ext still said png.
    const res = await uploadLogo(Buffer.alloc(2 * 1024 * 1024 + 1), "image/png");
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, "El logo no puede superar los 2 MB");

    assert.deepEqual(readFileSync(join(uploads, "logo.png")), live);
    assert.equal(logoExt(), "png");
    assert.deepEqual(readdirSync(uploads), ["logo.png"]);
  });

  test("a new format replaces the config only once its file exists", async () => {
    assert.equal((await uploadLogo(Buffer.from("png"), "image/png")).status, 200);
    const res = await uploadLogo(Buffer.from("jpg"), "image/jpeg");
    assert.equal(res.status, 200);
    assert.equal((await res.json()).path, "/uploads/logo.jpg");
    assert.equal(logoExt(), "jpg");
    assert.equal(readFileSync(join(uploads, "logo.jpg"), "utf8"), "jpg");
    // No temp file left behind.
    assert.deepEqual(readdirSync(uploads).sort(), ["logo.jpg", "logo.png"]);
  });

  test("a rejected type is refused in Spanish and writes nothing", async () => {
    const res = await uploadLogo(Buffer.from("<svg/>"), "image/svg+xml");
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /Solo se permiten/);
    assert.deepEqual(readdirSync(uploads), []);
    assert.equal(logoExt(), undefined);
  });

  test("the AI assistant keys save through texts and are validated (origin only, plain token, 0/1 flag)", async () => {
    let res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { chat_widget_base_url: "https://chat.example.com", chat_widget_website_token: "nhSoM4giGmmMeVZgqPY9CgFb", whatsapp_bot_enabled: "1" },
    });
    assert.equal(res.status, 200);
    let cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.chat_widget_base_url, "https://chat.example.com");
    assert.equal(cfg.chat_widget_website_token, "nhSoM4giGmmMeVZgqPY9CgFb");
    assert.equal(cfg.whatsapp_bot_enabled, "1");

    for (const body of [
      { chat_widget_base_url: "http://chat.example.com" },
      { chat_widget_base_url: "https://chat.example.com/widget" },
      { chat_widget_base_url: "https://chat.example.com/" },
      { chat_widget_base_url: "https://chat.example.com?x=1" },
      { chat_widget_base_url: "javascript:alert(1)" },
      { chat_widget_website_token: "<script>" },
      { chat_widget_website_token: "short123" },
      { chat_widget_website_token: "with_underscore_token" },
      { chat_widget_website_token: "a".repeat(65) },
      { chat_widget_website_token: 12345678901 },
      { whatsapp_bot_enabled: "yes" },
    ]) {
      res = await call("POST", "/api/site/texts", { token: TOKEN, body });
      assert.equal(res.status, 400, JSON.stringify(body));
      if (!("whatsapp_bot_enabled" in body)) assert.match((await res.json()).error, /chat debe/, JSON.stringify(body));
    }
    cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.chat_widget_base_url, "https://chat.example.com", "a rejected value must not overwrite");

    // A port is part of an origin; 10 and 64 characters are the token's bounds.
    for (const body of [
      { chat_widget_base_url: "https://chat.example.com:8443" },
      { chat_widget_website_token: "a".repeat(10) },
      { chat_widget_website_token: "Z9".repeat(32) },
    ]) {
      res = await call("POST", "/api/site/texts", { token: TOKEN, body });
      assert.equal(res.status, 200, JSON.stringify(body));
    }

    res = await call("POST", "/api/site/texts", { token: TOKEN, body: { chat_widget_base_url: "", chat_widget_website_token: "", whatsapp_bot_enabled: "0" } });
    assert.equal(res.status, 200);
    cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.chat_widget_base_url, "");
    assert.equal(cfg.chat_widget_website_token, "");
  });

  test("the chat widget keys need the panel token to write and to read back", async () => {
    let res = await call("POST", "/api/site/texts", {
      body: { chat_widget_base_url: "https://chat.example.com", chat_widget_website_token: "nhSoM4giGmmMeVZgqPY9CgFb" },
    });
    assert.equal(res.status, 401);
    res = await call("POST", "/api/site/texts", {
      token: jwt.sign({ role: "admin" }, "another-secret"),
      body: { chat_widget_base_url: "https://chat.example.com" },
    });
    assert.equal(res.status, 401);

    res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { chat_widget_base_url: "https://chat.example.com", chat_widget_website_token: "nhSoM4giGmmMeVZgqPY9CgFb" },
    });
    assert.equal(res.status, 200);
    // Not part of the unauthenticated public config, with or without a bad token.
    for (const token of [undefined, "not-a-jwt"]) {
      const cfg = await (await call("GET", "/api/site/config", { token })).json();
      assert.equal("chat_widget_base_url" in cfg, false);
      assert.equal("chat_widget_website_token" in cfg, false);
      assert.equal("chat_widget_url" in cfg, false);
      assert.equal("chat_widget_token" in cfg, false);
    }
    await call("POST", "/api/site/texts", { token: TOKEN, body: { chat_widget_base_url: "", chat_widget_website_token: "" } });
  });
});

describe("POST /api/site/texts — business rules", () => {
  const rules = {
    rules_sells: "Material de oficina para empresas",
    rules_takes_orders: "1",
    rules_orders_how: "Solo productos del catálogo",
    rules_payment: "Transferencia",
    rules_handoff: "Presupuestos y quejas",
    rules_never_promise: "Plazos de entrega",
    rules_notes: "Atender en horario de oficina",
  };

  test("saves all 7 keys with the admin token", async () => {
    const res = await call("POST", "/api/site/texts", { token: TOKEN, body: rules });
    assert.equal(res.status, 200);
    const cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    for (const [key, value] of Object.entries(rules)) {
      assert.equal(cfg[key], value, key);
    }
  });

  test("rejects rules_notes over 1500 characters and writes nothing", async () => {
    let res = await call("POST", "/api/site/texts", { token: TOKEN, body: rules });
    assert.equal(res.status, 200);

    res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { rules_sells: "No se guarda", rules_notes: "x".repeat(1501) },
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, "«Notas para el asistente» admite como máximo 1.500 caracteres");

    const cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.rules_notes, rules.rules_notes);
    assert.equal(cfg.rules_sells, rules.rules_sells);
  });

  test("accepts exactly 1500 characters, accents counted as one each", async () => {
    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { rules_notes: "á".repeat(1500) },
    });
    assert.equal(res.status, 200);
    const cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.rules_notes, "á".repeat(1500));
  });

  test("rejects an invalid rules_takes_orders value", async () => {
    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { rules_takes_orders: "yes" },
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, "Valor no válido para «¿Tomas pedidos?»");
  });

  test("rejects a rules key sent with lang and writes nothing", async () => {
    setRawConfig("site_languages", "es,de");
    setRawConfig("default_language", "es");

    const res = await call("POST", "/api/site/texts", {
      token: TOKEN,
      body: { lang: "de", rules_sells: "Regeln" },
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, "Campo no traducible: rules_sells");
    assert.equal(
      db.prepare("SELECT value FROM config_i18n WHERE key = 'rules_sells' AND lang = 'de'").get(),
      undefined,
    );
  });

  test("GET /api/site/config exposes the rules only with a panel token", async () => {
    let res = await call("POST", "/api/site/texts", { token: TOKEN, body: rules });
    assert.equal(res.status, 200);

    const anon = await (await call("GET", "/api/site/config")).json();
    assert.equal("rules_sells" in anon, false);
    const cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.rules_sells, rules.rules_sells);
  });
});

describe("POST /api/site/texts — service_plan (Mi servicio)", () => {
  const plan = JSON.stringify({
    billing: "annual",
    website: true,
    agents: [
      { key: "maintenance", name: "Website Maintenance" },
      { key: "gap-hunter", name: "Content Gap Hunter" },
    ],
  });

  test("saves it with the admin token and returns it only with a panel session", async () => {
    const res = await call("POST", "/api/site/texts", { token: TOKEN, body: { service_plan: plan } });
    assert.equal(res.status, 200);
    const cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.service_plan, plan);
    for (const token of [undefined, "not-a-jwt"]) {
      const pub = await (await call("GET", "/api/site/config", { token })).json();
      assert.equal("service_plan" in pub, false);
    }
  });

  test("refuses it without a token", async () => {
    const res = await call("POST", "/api/site/texts", { body: { service_plan: plan } });
    assert.equal(res.status, 401);
  });

  test("rejects malformed plans and writes nothing", async () => {
    await call("POST", "/api/site/texts", { token: TOKEN, body: { service_plan: plan } });
    const bad = [
      "not json",
      JSON.stringify([]),
      JSON.stringify({ billing: "weekly" }),
      JSON.stringify({ website: "yes" }),
      JSON.stringify({ agents: [{ name: "" }] }),
      JSON.stringify({ agents: [{ name: "x".repeat(81) }] }),
      JSON.stringify({ agents: [{ name: "Ok", key: "Bad Key" }] }),
      JSON.stringify({ agents: [{ name: "Ok", price: 5 }] }),
      JSON.stringify({ agents: Array.from({ length: 21 }, (_, i) => ({ name: `A${i}` })) }),
      JSON.stringify({ billing: "annual", extra: 1 }),
    ];
    for (const value of bad) {
      const res = await call("POST", "/api/site/texts", {
        token: TOKEN,
        body: { service_plan: value, page_blog_title: "No se guarda" },
      });
      assert.equal(res.status, 400, value);
      assert.equal((await res.json()).error, "Valor no válido para service_plan");
    }
    const cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.service_plan, plan);
    assert.notEqual(cfg.page_blog_title, "No se guarda");
  });

  test("an empty string clears it", async () => {
    const res = await call("POST", "/api/site/texts", { token: TOKEN, body: { service_plan: "" } });
    assert.equal(res.status, 200);
    const cfg = await (await call("GET", "/api/site/config", { token: TOKEN })).json();
    assert.equal(cfg.service_plan, "");
  });

  test("the assistant's reading key opens /api/knowledge, is validated and is never read back", async () => {
    const key = "a1".repeat(32);
    const saved = process.env.KNOWLEDGE_API_TOKEN;
    delete process.env.KNOWLEDGE_API_TOKEN;
    try {
      assert.equal((await call("GET", "/api/knowledge", { token: key })).status, 404);
      let res = await call("POST", "/api/site/texts", { body: { knowledge_api_token: key } });
      assert.equal(res.status, 401);
      for (const bad of ["short", "a".repeat(129), "with space ".repeat(4), 12345]) {
        res = await call("POST", "/api/site/texts", { token: TOKEN, body: { knowledge_api_token: bad } });
        assert.equal(res.status, 400, String(bad));
      }
      res = await call("POST", "/api/site/texts", { token: TOKEN, body: { knowledge_api_token: key } });
      assert.equal(res.status, 200);
      assert.equal((await call("GET", "/api/knowledge", { token: key })).status, 200);
      assert.equal((await call("GET", "/api/knowledge/search?q=a", { token: key })).status, 200);
      assert.equal((await call("GET", "/api/knowledge", { token: "b".repeat(64) })).status, 401);
      for (const token of [undefined, TOKEN]) {
        const text = await (await call("GET", "/api/site/config", { token })).text();
        assert.equal(text.includes("knowledge_api_token"), false);
        assert.equal(text.includes(key), false);
      }
      // The environment wins.
      process.env.KNOWLEDGE_API_TOKEN = "from-the-environment";
      assert.equal((await call("GET", "/api/knowledge", { token: key })).status, 401);
      assert.equal((await call("GET", "/api/knowledge", { token: "from-the-environment" })).status, 200);
      delete process.env.KNOWLEDGE_API_TOKEN;
      // Cleared, the route is off again.
      await call("POST", "/api/site/texts", { token: TOKEN, body: { knowledge_api_token: "" } });
      assert.equal((await call("GET", "/api/knowledge", { token: key })).status, 404);
    } finally {
      if (saved === undefined) delete process.env.KNOWLEDGE_API_TOKEN;
      else process.env.KNOWLEDGE_API_TOKEN = saved;
    }
  });
});
