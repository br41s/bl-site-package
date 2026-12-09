import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import {
  siteAccess,
  mountSiteAccess,
  SITE_ACCESS_MAX_FAILURES,
  SITE_ACCESS_WINDOW_MS,
} from "./site-access.js";

const servers = [];

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      const { port } = server.address();
      resolve({ server, port, base: `http://127.0.0.1:${port}` });
    });
  });
}

after(() => {
  for (const s of servers) s.close();
});

function basic(user, pass) {
  return "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
}

// Raw-path request: fetch() normalises ".." in URLs, so we use node:http to
// send the exact bytes on the wire (the case the gate must defend).
function rawGet(port, path) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method: "GET", path },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (body += c));
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function makeAuthedApp(envOverrides = {}) {
  const env = {
    SITE_ACCESS_USER: "admin",
    SITE_ACCESS_PASSWORD: "secret",
    ...envOverrides,
  };
  const app = express();
  // Simulate one trusted proxy hop so X-Forwarded-For sets req.ip (see
  // client-ip.test.js). This lets tests model distinct visitors.
  app.set("trust proxy", 1);
  mountSiteAccess(app, env);
  app.get("/", (req, res) => {
    res.setHeader("X-Test", "1");
    res.type("html").send("<h1>ok</h1>");
  });
  app.post("/", (req, res) => res.json({ posted: true }));
  app.get("/api/site/config", (req, res) => res.json({ ok: true }));
  app.post("/api/monei/callback", (req, res) => res.json({ received: true }));
  app.get("/api", (req, res) => res.json({ api: true }));
  app.get("/api/setup/status", (req, res) => res.json({ configured: false }));
  app.post("/api/setup/complete", (req, res) => res.json({ success: true }));
  app.delete("/api/setup/reset", (req, res) => res.json({ success: true }));
  app.get("/apifoo", (req, res) => res.json({ apifoo: true }));
  app.get("/panel", (req, res) => res.type("html").send("<p>panel</p>"));
  app.get("/panel.js", (req, res) => res.type("js").send("console.log('p');"));
  app.get("/panel.js.map", (req, res) => res.json({ map: true }));
  app.get("/panelx", (req, res) => res.type("html").send("<p>panelx</p>"));
  app.get("/style-panel.css", (req, res) => res.type("css").send("body{}"));
  app.get("/fonts/fonts.css", (req, res) => res.type("css").send("@font-face{}"));
  app.get("/fonts/../index.html", (req, res) => res.type("html").send("<p>leak</p>"));
  app.get("/static.css", (req, res) => res.type("css").send("h1{}"));
  // A handler that would be reached if /api/../index.html slipped through
  // the gate (express.static normalises; the gate must gate it first).
  app.get("/index.html", (req, res) => res.type("html").send("<p>index</p>"));
  return app;
}

describe("siteAccess config", () => {
  test("a. returns null when no env vars are set", () => {
    assert.equal(siteAccess({}), null);
  });

  test("a. returns null when both are empty strings", () => {
    assert.equal(siteAccess({ SITE_ACCESS_USER: "", SITE_ACCESS_PASSWORD: "" }), null);
  });

  test("b. throws when only SITE_ACCESS_USER is set", () => {
    assert.throws(
      () => siteAccess({ SITE_ACCESS_USER: "admin" }),
      { message: "SITE_ACCESS_USER y SITE_ACCESS_PASSWORD van juntas: falta una de las dos." },
    );
  });

  test("b. throws when only SITE_ACCESS_PASSWORD is set", () => {
    assert.throws(
      () => siteAccess({ SITE_ACCESS_PASSWORD: "secret" }),
      { message: "SITE_ACCESS_USER y SITE_ACCESS_PASSWORD van juntas: falta una de las dos." },
    );
  });

  test("exports the limiter constants", () => {
    assert.equal(SITE_ACCESS_MAX_FAILURES, 10);
    assert.equal(SITE_ACCESS_WINDOW_MS, 15 * 60 * 1000);
  });
});

describe("c. unconfigured = unchanged", () => {
  let baseA;
  let baseB;

  before(async () => {
    const buildHandlers = (app) => {
      app.get("/", (req, res) => {
        res.setHeader("X-Test", "1");
        res.type("html").send("<h1>ok</h1>");
      });
      app.get("/api/x", (req, res) => res.json({ ok: true }));
      app.get("/static.css", (req, res) => res.type("css").send("h1{}"));
    };

    const appA = express();
    buildHandlers(appA);

    const appB = express();
    mountSiteAccess(appB, {});
    buildHandlers(appB);

    baseA = (await listen(appA)).base;
    baseB = (await listen(appB)).base;
  });

  test("same status, body and headers (except date) for /", async () => {
    const [ra, rb] = await Promise.all([fetch(`${baseA}/`), fetch(`${baseB}/`)]);
    assert.equal(rb.status, ra.status);
    assert.equal(await rb.text(), await ra.text());
    const ha = Object.fromEntries(ra.headers.entries());
    const hb = Object.fromEntries(rb.headers.entries());
    delete ha.date;
    delete hb.date;
    assert.deepEqual(hb, ha);
  });

  test("same status, body and headers (except date) for /api/x", async () => {
    const [ra, rb] = await Promise.all([fetch(`${baseA}/api/x`), fetch(`${baseB}/api/x`)]);
    assert.equal(rb.status, ra.status);
    assert.equal(await rb.text(), await ra.text());
    const ha = Object.fromEntries(ra.headers.entries());
    const hb = Object.fromEntries(rb.headers.entries());
    delete ha.date;
    delete hb.date;
    assert.deepEqual(hb, ha);
  });

  test("same status, body and headers (except date) for /static.css", async () => {
    const [ra, rb] = await Promise.all([fetch(`${baseA}/static.css`), fetch(`${baseB}/static.css`)]);
    assert.equal(rb.status, ra.status);
    assert.equal(await rb.text(), await ra.text());
    const ha = Object.fromEntries(ra.headers.entries());
    const hb = Object.fromEntries(rb.headers.entries());
    delete ha.date;
    delete hb.date;
    assert.deepEqual(hb, ha);
  });
});

describe("d. configured: auth behaviour", () => {
  let base;

  before(async () => {
    base = (await listen(makeAuthedApp())).base;
  });

  test("no header -> 401 with WWW-Authenticate and no-store", async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("www-authenticate"), 'Basic realm="Acceso restringido", charset="UTF-8"');
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.match(res.headers.get("content-type") || "", /^text\/plain/);
    assert.equal(await res.text(), "Acceso restringido.");
  });

  test("wrong user -> 401", async () => {
    const res = await fetch(`${base}/`, { headers: { Authorization: basic("wrong", "secret") } });
    assert.equal(res.status, 401);
  });

  test("wrong password -> 401", async () => {
    const res = await fetch(`${base}/`, { headers: { Authorization: basic("admin", "nope") } });
    assert.equal(res.status, 401);
  });

  test("Bearer scheme -> 401", async () => {
    const res = await fetch(`${base}/`, { headers: { Authorization: "Bearer x" } });
    assert.equal(res.status, 401);
  });

  test("garbage Basic value -> 401", async () => {
    const res = await fetch(`${base}/`, { headers: { Authorization: "Basic !!!" } });
    assert.equal(res.status, 401);
  });

  test("Basic value with no colon -> 401", async () => {
    const noColon = "Basic " + Buffer.from("nocolon").toString("base64");
    const res = await fetch(`${base}/`, { headers: { Authorization: noColon } });
    assert.equal(res.status, 401);
  });

  test("right credentials -> 200 with Cache-Control: private, no-store", async () => {
    const res = await fetch(`${base}/`, { headers: { Authorization: basic("admin", "secret") } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(await res.text(), "<h1>ok</h1>");
  });

  test("password containing colons works", async () => {
    const { base: colonBase } = await listen(makeAuthedApp({
      SITE_ACCESS_USER: "admin",
      SITE_ACCESS_PASSWORD: "a:b:c",
    }));
    const res = await fetch(`${colonBase}/`, { headers: { Authorization: basic("admin", "a:b:c") } });
    assert.equal(res.status, 200);
  });
});

describe("e. exempt paths and bypass attempts", () => {
  let base;
  let port;

  before(async () => {
    const srv = await listen(makeAuthedApp());
    base = srv.base;
    port = srv.port;
  });

  test("GET /api/site/config without credentials -> 200 (exempt)", async () => {
    const res = await fetch(`${base}/api/site/config`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  test("POST /api/monei/callback without credentials -> 200 (exempt)", async () => {
    const res = await fetch(`${base}/api/monei/callback`, { method: "POST" });
    assert.equal(res.status, 200);
  });

  test("POST /api/setup/complete is GATED: the first-run takeover needs the gate's credentials", async () => {
    const res = await fetch(`${base}/api/setup/complete`, { method: "POST" });
    assert.equal(res.status, 401);
    const ok = await fetch(`${base}/api/setup/complete`, {
      method: "POST",
      headers: { Authorization: basic("admin", "secret") },
    });
    assert.equal(ok.status, 200);
  });

  test("POST /api/setup/complete stays GATED however Express would still route it", async () => {
    for (const p of ["/api/setup/complete/", "/api/setup/COMPLETE", "/api/Setup/Complete//", "/API/setup/complete"]) {
      const res = await fetch(`${base}${p}`, { method: "POST" });
      assert.equal(res.status, 401, p);
    }
  });

  test("the rest of /api/setup stays exempt (status for the panel, reset carries a Bearer)", async () => {
    assert.equal((await fetch(`${base}/api/setup/status`)).status, 200);
    const reset = await fetch(`${base}/api/setup/reset`, {
      method: "DELETE",
      headers: { Authorization: "Bearer panel-token" },
    });
    assert.equal(reset.status, 200);
  });

  test("GET /api without credentials -> 200 (exempt)", async () => {
    const res = await fetch(`${base}/api`);
    assert.equal(res.status, 200);
  });

  test("GET /panel without credentials -> 200 (exempt)", async () => {
    const res = await fetch(`${base}/panel`);
    assert.equal(res.status, 200);
  });

  test("GET /panel.js without credentials -> 200 (exempt)", async () => {
    const res = await fetch(`${base}/panel.js`);
    assert.equal(res.status, 200);
  });

  test("GET /style-panel.css without credentials -> 200 (exempt)", async () => {
    const res = await fetch(`${base}/style-panel.css`);
    assert.equal(res.status, 200);
  });

  test("GET /fonts/fonts.css without credentials -> 200 (exempt)", async () => {
    const res = await fetch(`${base}/fonts/fonts.css`);
    assert.equal(res.status, 200);
  });

  test("GET /apifoo without credentials -> 401 (not exempt)", async () => {
    const res = await fetch(`${base}/apifoo`);
    assert.equal(res.status, 401);
  });

  test("GET /panelx without credentials -> 401 (not exempt)", async () => {
    const res = await fetch(`${base}/panelx`);
    assert.equal(res.status, 401);
  });

  test("GET /panel.js.map without credentials -> 401 (not exempt)", async () => {
    const res = await fetch(`${base}/panel.js.map`);
    assert.equal(res.status, 401);
  });

  test("GET /API/x without credentials -> 401 (case-sensitive, not exempt)", async () => {
    const res = await fetch(`${base}/API/x`);
    assert.equal(res.status, 401);
  });

  test("raw /api/../index.html is GATED, not exempt", async () => {
    const res = await rawGet(port, "/api/../index.html");
    assert.equal(res.status, 401);
  });

  test("raw /api/%2e%2e/index.html is GATED, not exempt", async () => {
    const res = await rawGet(port, "/api/%2e%2e/index.html");
    assert.equal(res.status, 401);
  });

  test("raw /fonts/../index.html is GATED, not exempt", async () => {
    const res = await rawGet(port, "/fonts/../index.html");
    assert.equal(res.status, 401);
  });
});

describe("f. limiter (per clientIp)", () => {
  let base;

  before(async () => {
    base = (await listen(makeAuthedApp())).base;
  });

  test("10 wrong attempts -> 401 each; 11th -> 429; right creds still 429; other IP ok", async () => {
    const ip7 = { "X-Forwarded-For": "203.0.113.7" };
    const wrong = { ...ip7, Authorization: basic("admin", "wrong") };
    const right = { ...ip7, Authorization: basic("admin", "secret") };

    for (let i = 1; i <= 10; i++) {
      const res = await fetch(`${base}/`, { headers: wrong });
      assert.equal(res.status, 401, `attempt ${i} should be 401`);
    }

    const eleventh = await fetch(`${base}/`, { headers: wrong });
    assert.equal(eleventh.status, 429);
    assert.equal(eleventh.headers.get("cache-control"), "no-store");
    const retryAfter = Number(eleventh.headers.get("retry-after"));
    assert.ok(Number.isFinite(retryAfter) && retryAfter > 0, "Retry-After must be a positive number");
    assert.equal(await eleventh.text(), "Demasiados intentos. Vuelve a intentarlo más tarde.");

    // Correct credentials from the same locked IP are still refused.
    const stillLocked = await fetch(`${base}/`, { headers: right });
    assert.equal(stillLocked.status, 429);

    // A different clientIp is unaffected.
    const otherIp = await fetch(`${base}/`, {
      headers: { "X-Forwarded-For": "203.0.113.8", Authorization: basic("admin", "secret") },
    });
    assert.equal(otherIp.status, 200);
  });

  test("requests with NO header from a fresh IP 20 times -> always 401, never 429", async () => {
    for (let i = 1; i <= 20; i++) {
      const res = await fetch(`${base}/`, {
        headers: { "X-Forwarded-For": `203.0.113.${100 + i}` },
      });
      assert.equal(res.status, 401, `request ${i} with no header should be 401, not 429`);
    }
  });

  test("a different clientIp is not affected by another IP's failures", async () => {
    // Burn 10 failures for a fresh IP.
    const burned = "203.0.113.50";
    for (let i = 0; i < 10; i++) {
      await fetch(`${base}/`, {
        headers: { "X-Forwarded-For": burned, Authorization: basic("admin", "bad") },
      });
    }
    const burnedRes = await fetch(`${base}/`, {
      headers: { "X-Forwarded-For": burned, Authorization: basic("admin", "bad") },
    });
    assert.equal(burnedRes.status, 429);

    // Fresh IP can still authenticate.
    const fresh = await fetch(`${base}/`, {
      headers: { "X-Forwarded-For": "203.0.113.51", Authorization: basic("admin", "secret") },
    });
    assert.equal(fresh.status, 200);
  });
});

describe("g. method coverage", () => {
  let base;

  before(async () => {
    base = (await listen(makeAuthedApp())).base;
  });

  test("HEAD / without creds -> 401", async () => {
    const res = await fetch(`${base}/`, { method: "HEAD" });
    assert.equal(res.status, 401);
  });

  test("POST / without creds -> 401", async () => {
    const res = await fetch(`${base}/`, { method: "POST" });
    assert.equal(res.status, 401);
  });

  test("POST / with right creds -> reaches handler", async () => {
    const res = await fetch(`${base}/`, {
      method: "POST",
      headers: { Authorization: basic("admin", "secret") },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { posted: true });
  });
});
