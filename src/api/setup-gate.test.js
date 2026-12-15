import { test, describe, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time, so point it at a throwaway dir
// before anything that imports it loads.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-setup-gate-")), "app.db");
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const db = (await import("../db/database.js")).default;
const setupRouter = (await import("./setup.js")).default;

const KEY = "pool-automation-secret";
const BODY = { companyName: "Acme", sector: "Tech", panelPassword: "password123" };

let server;
let baseUrl;
const originalKey = process.env.RENTAL_AUTOMATION_KEY;

before(async () => {
  const app = express();
  app.use(express.json());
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
  db.exec("DELETE FROM config;");
});

afterEach(() => {
  if (originalKey === undefined) delete process.env.RENTAL_AUTOMATION_KEY;
  else process.env.RENTAL_AUTOMATION_KEY = originalKey;
});

function complete(headers = {}) {
  return fetch(baseUrl + "/api/setup/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(BODY),
  });
}

async function configured() {
  const res = await fetch(baseUrl + "/api/setup/status");
  return (await res.json()).configured;
}

describe("POST /api/setup/complete on an instance with RENTAL_AUTOMATION_KEY", () => {
  test("refuses a request without the key and writes nothing", async () => {
    process.env.RENTAL_AUTOMATION_KEY = KEY;
    const res = await complete();
    assert.equal(res.status, 403);
    assert.equal(await configured(), false);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM config").get().n, 0);
  });

  test("refuses a wrong key", async () => {
    process.env.RENTAL_AUTOMATION_KEY = KEY;
    const res = await complete({ "X-Automation-Key": "not-the-key" });
    assert.equal(res.status, 403);
    assert.equal(await configured(), false);
  });

  test("completes setup with the matching key", async () => {
    process.env.RENTAL_AUTOMATION_KEY = KEY;
    const res = await complete({ "X-Automation-Key": KEY });
    assert.equal(res.status, 200);
    assert.equal(await configured(), true);
  });

  test("an already configured instance still answers 409, key or not", async () => {
    process.env.RENTAL_AUTOMATION_KEY = KEY;
    assert.equal((await complete({ "X-Automation-Key": KEY })).status, 200);
    assert.equal((await complete({ "X-Automation-Key": KEY })).status, 409);
    assert.equal((await complete()).status, 409);
  });
});

describe("POST /api/setup/complete without RENTAL_AUTOMATION_KEY", () => {
  test("the wizard works as before, with no header", async () => {
    delete process.env.RENTAL_AUTOMATION_KEY;
    const res = await complete();
    assert.equal(res.status, 200);
    assert.equal(await configured(), true);
  });

  test("an empty header never counts as a key", async () => {
    delete process.env.RENTAL_AUTOMATION_KEY;
    const res = await complete({ "X-Automation-Key": "" });
    assert.equal(res.status, 200);
  });
});
