import { test, describe, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so this has to be set before
// mailer.js (which imports it) is loaded.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-mailer-")), "app.db");

const db = (await import("../db/database.js")).default;
const {
  canMailVisitors,
  fromHeader,
  ownerNoticeName,
  getMailSettings,
  isPlainAddress,
  isSmtpConfigured,
  isNotifyEmailConfigured,
  recordContactEmailResult,
  getLastContactEmail,
  recordVisitorEmailResult,
  getLastVisitorEmail,
  _resetLastContactEmail,
} = await import("./mailer.js");

// Writing config directly instead of via setConfig(): setConfig triggers
// scheduleRebuild(), which would fire a real Eleventy build 400ms into the run.
function setRawConfig(key, value) {
  db.prepare(
    "INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)",
  ).run(key, value);
}

const SMTP_ENV = [
  "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "NOTIFY_EMAIL",
  "RELAY_SMTP_HOST", "RELAY_SMTP_PORT", "RELAY_SMTP_USER", "RELAY_SMTP_PASS", "RELAY_SMTP_FROM",
];

function setRelayEnv() {
  process.env.RELAY_SMTP_HOST = "smtp-relay.example.com";
  process.env.RELAY_SMTP_PORT = "2525";
  process.env.RELAY_SMTP_USER = "login@relay.example.com";
  process.env.RELAY_SMTP_PASS = "relay-secret";
  process.env.RELAY_SMTP_FROM = "web@pool.example.com";
}

beforeEach(() => {
  db.prepare("DELETE FROM config").run();
  for (const k of SMTP_ENV) delete process.env[k];
  _resetLastContactEmail();
});

after(() => db.close());

describe("mail settings resolution", () => {
  test("reads from panel config", () => {
    setRawConfig("smtp_host", "smtp.example.com");
    setRawConfig("smtp_user", "user@example.com");
    setRawConfig("smtp_pass", "secret");
    setRawConfig("smtp_port", "465");
    setRawConfig("notify_email", "owner@example.com");

    const s = getMailSettings();
    assert.equal(s.host, "smtp.example.com");
    assert.equal(s.port, 465);
    assert.equal(s.notifyEmail, "owner@example.com");
  });

  test("env var wins over panel config", () => {
    setRawConfig("smtp_host", "panel.example.com");
    process.env.SMTP_HOST = "env.example.com";
    assert.equal(getMailSettings().host, "env.example.com");
  });

  test("defaults to port 587 when unset", () => {
    assert.equal(getMailSettings().port, 587);
  });
});

describe("shared relay fallback", () => {
  test("used when the instance has no SMTP of its own", () => {
    setRelayEnv();
    const s = getMailSettings();
    assert.equal(s.relayed, true);
    assert.equal(s.host, "smtp-relay.example.com");
    assert.equal(s.port, 2525);
    assert.equal(s.from, "web@pool.example.com", "relay login is not a sender");
    assert.equal(isSmtpConfigured(s), true);
  });

  test("the client's own panel SMTP wins over the relay", () => {
    setRelayEnv();
    setRawConfig("smtp_host", "smtp.client.example");
    setRawConfig("smtp_user", "me@client.example");
    setRawConfig("smtp_pass", "secret");
    const s = getMailSettings();
    assert.equal(s.relayed, false);
    assert.equal(s.host, "smtp.client.example");
    assert.equal(s.from, "me@client.example", "own SMTP keeps sending as its login");
  });

  test("an incomplete own SMTP falls back to the relay whole, never mixed", () => {
    setRelayEnv();
    setRawConfig("smtp_host", "smtp.client.example");
    const s = getMailSettings();
    assert.equal(s.relayed, true);
    assert.equal(s.host, "smtp-relay.example.com");
    assert.equal(s.user, "login@relay.example.com");
  });

  test("an incomplete relay is not a relay", () => {
    setRelayEnv();
    delete process.env.RELAY_SMTP_PASS;
    assert.equal(getMailSettings().relayed, false);
    assert.equal(isSmtpConfigured(), false);
  });

  test("SMTP_FROM overrides the sender of an env-level SMTP", () => {
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_USER = "login@example.com";
    process.env.SMTP_PASS = "secret";
    process.env.SMTP_FROM = "hola@example.com";
    assert.equal(getMailSettings().from, "hola@example.com");
  });
});

describe("visitor mail stays off the relay", () => {
  test("the relay alone sends to the owner, never to a visitor", () => {
    setRelayEnv();
    assert.equal(isSmtpConfigured(), true);
    assert.equal(canMailVisitors(), false);
  });

  test("the client's own SMTP mails visitors", () => {
    setRelayEnv();
    setRawConfig("smtp_host", "smtp.client.example");
    setRawConfig("smtp_user", "me@client.example");
    setRawConfig("smtp_pass", "secret");
    assert.equal(canMailVisitors(), true);
  });
});

describe("isPlainAddress (Reply-To)", () => {
  test("one plain address passes", () => {
    assert.equal(isPlainAddress("ana@example.com"), true);
  });

  test("lists, display names, newlines and junk do not", () => {
    for (const bad of ["a@b.c, evil@x.y", "Ana <a@b.c>", "a@b.c\r\nBcc: x@y.z", "a@b.c;x@y.z", "", "nope", undefined]) {
      assert.equal(isPlainAddress(bad), false, String(bad));
    }
  });
});

describe("fromHeader", () => {
  test("display name over the sender address, as an object", () => {
    assert.deepEqual(fromHeader({ from: "web@pool.example.com" }, "Ferretería Pepe"), {
      name: "Ferretería Pepe",
      address: "web@pool.example.com",
    });
  });

  test("a visitor name cannot inject a header line", () => {
    const h = fromHeader({ from: "a@b.c" }, "Eve\r\nBcc: x@evil.example");
    assert.equal(h.name.includes("\n"), false);
    assert.equal(h.name.includes("\r"), false);
  });

  test("empty name falls back to Web", () => {
    assert.equal(fromHeader({ from: "a@b.c" }, "").name, "Web");
    assert.equal(fromHeader({ from: "a@b.c" }, undefined).name, "Web");
  });
});

describe("configuration booleans", () => {
  test("false on a fresh instance", () => {
    assert.equal(isSmtpConfigured(), false);
    assert.equal(isNotifyEmailConfigured(), false);
  });

  test("smtp needs host, user and pass together", () => {
    setRawConfig("smtp_host", "smtp.example.com");
    setRawConfig("smtp_user", "user@example.com");
    assert.equal(isSmtpConfigured(), false, "missing pass must not read as configured");
    setRawConfig("smtp_pass", "secret");
    assert.equal(isSmtpConfigured(), true);
  });

  test("notify email is independent of smtp", () => {
    setRawConfig("notify_email", "owner@example.com");
    assert.equal(isNotifyEmailConfigured(), true);
    assert.equal(isSmtpConfigured(), false);
  });
});

describe("last contact e-mail outcome", () => {
  test("null until an attempt happens", () => {
    assert.equal(getLastContactEmail(), null);
  });

  test("records success without an error class", () => {
    recordContactEmailResult(true);
    const last = getLastContactEmail();
    assert.equal(last.ok, true);
    assert.equal(last.error, null);
    assert.ok(!Number.isNaN(Date.parse(last.at)));
  });

  test("records the error code, never the message", () => {
    const err = new Error("535 auth failed for user@example.com");
    err.code = "EAUTH";
    recordContactEmailResult(false, err);

    const last = getLastContactEmail();
    assert.equal(last.ok, false);
    assert.equal(last.error, "EAUTH");
    assert.ok(
      !JSON.stringify(last).includes("user@example.com"),
      "the SMTP rejection string must not leak into the reported state",
    );
  });

  test("falls back to a placeholder when the error carries no code", () => {
    recordContactEmailResult(false, {});
    assert.equal(getLastContactEmail().error, "unknown");
  });
});

describe("last visitor e-mail outcome", () => {
  test("null until an attempt happens", () => {
    assert.equal(getLastVisitorEmail(), null);
  });

  test("tracks independently of the owner notification", () => {
    recordContactEmailResult(true);
    recordVisitorEmailResult(false, { code: "ECONNRESET" });

    assert.equal(getLastContactEmail().ok, true);
    assert.equal(getLastVisitorEmail().ok, false);
    assert.equal(getLastVisitorEmail().error, "ECONNRESET");
  });
});

describe("ownerNoticeName", () => {
  it("names the company and the kind of notice, never the visitor", () => {
    assert.equal(ownerNoticeName("Bicicletas Ondina", "Formulario web"), "Bicicletas Ondina · Formulario web");
    assert.equal(ownerNoticeName("", "Pedidos"), "Web · Pedidos");
    assert.equal(ownerNoticeName(undefined, "Pedidos"), "Web · Pedidos");
  });
});
