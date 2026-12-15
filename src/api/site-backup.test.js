import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Same throwaway-directory pattern as site.test.js: database.js and
// uploads-dir.js resolve their paths at import time.
const dataDir = mkdtempSync(join(tmpdir(), "bl-site-backup-"));
process.env.DB_PATH = join(dataDir, "app.db");
process.env.JWT_SECRET = "test-secret-for-site-backup";
process.env.UPLOADS_DIR = mkdtempSync(join(tmpdir(), "bl-site-backup-uploads-"));
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const Database = (await import("better-sqlite3")).default;
const db = (await import("../db/database.js")).default;
const siteRouter = (await import("./site.js")).default;
const { TEMP_PREFIX } = await import("../backup/site-backup.js");

const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);
const uploadsDir = process.env.UPLOADS_DIR;

let server;
let baseUrl;

before(async () => {
  db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").run(
    "company_name",
    "Copia S.L.",
  );
  writeFileSync(join(uploadsDir, "abc123.webp"), "webp-bytes");
  mkdirSync(join(uploadsDir, "nested"));
  writeFileSync(join(uploadsDir, "nested", "deep.png"), "png-bytes");
  // In flight in the logo route: not part of the site's data.
  writeFileSync(join(uploadsDir, ".logo-deadbeef.tmp"), "partial");
  // A link must never pull a file from elsewhere on the host into the archive.
  const outside = join(mkdtempSync(join(tmpdir(), "bl-site-backup-outside-")), "secret.txt");
  writeFileSync(outside, "not yours");
  symlinkSync(outside, join(uploadsDir, "link.txt"));
  // Incompressible and larger than any socket buffer, so a response whose
  // body is not read stays in flight (the concurrency test relies on it).
  writeFileSync(join(uploadsDir, "big.bin"), randomBytes(8 * 1024 * 1024));

  const app = express();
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

function getBackup(options = {}) {
  return fetch(`${baseUrl}/api/site/backup`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
    ...options,
  });
}

function tempDirsLeft() {
  return readdirSync(dirname(process.env.DB_PATH)).filter((n) => n.startsWith(TEMP_PREFIX));
}

async function waitFor(check, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return check();
}

describe("GET /api/site/backup", () => {
  test("refuses a request without a panel token", async () => {
    const res = await fetch(`${baseUrl}/api/site/backup`);
    assert.equal(res.status, 401);
    const forged = jwt.sign({ role: "admin" }, "some-other-secret");
    const res2 = await fetch(`${baseUrl}/api/site/backup`, {
      headers: { Authorization: `Bearer ${forged}` },
    });
    assert.equal(res2.status, 401);
  });

  test("answers a gzip archive with the database snapshot and the uploads", async () => {
    const res = await getBackup();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/gzip");
    assert.match(
      res.headers.get("content-disposition"),
      /^attachment; filename="bl-site-backup-\d{8}-\d{6}\.tar\.gz"$/,
    );
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    const body = Buffer.from(await res.arrayBuffer());
    assert.equal(res.headers.get("content-length"), String(body.length));
    assert.equal(
      res.headers.get("x-backup-sha256"),
      createHash("sha256").update(body).digest("hex"),
    );

    // Read back with the system tar, an independent reader of the format.
    const out = mkdtempSync(join(tmpdir(), "bl-site-backup-out-"));
    writeFileSync(join(out, "b.tar.gz"), body);
    const listing = execFileSync("tar", ["-tzf", join(out, "b.tar.gz")], { encoding: "utf8" })
      .trim()
      .split("\n")
      .sort();
    assert.deepEqual(listing, [
      "app.db",
      "backup.json",
      "uploads/",
      "uploads/abc123.webp",
      "uploads/big.bin",
      "uploads/nested/deep.png",
    ]);
    execFileSync("tar", ["-xzf", "b.tar.gz"], { cwd: out });

    const snapshot = new Database(join(out, "app.db"), { readonly: true });
    const row = snapshot.prepare("SELECT value FROM config WHERE key = 'company_name'").get();
    snapshot.close();
    assert.equal(row.value, "Copia S.L.");

    assert.equal(readFileSync(join(out, "uploads", "nested", "deep.png"), "utf8"), "png-bytes");
    assert.ok(
      readFileSync(join(out, "uploads", "big.bin")).equals(readFileSync(join(uploadsDir, "big.bin"))),
    );
    const manifest = JSON.parse(readFileSync(join(out, "backup.json"), "utf8"));
    assert.equal(manifest.format, 1);
    assert.equal(manifest.uploads, 3);
    assert.match(manifest.app_version, /^\d+\.\d+\.\d+$/);

    assert.ok(await waitFor(() => tempDirsLeft().length === 0), "temp directory removed");
  });

  test("a second backup while one is running gets a 503", async () => {
    const first = await getBackup();
    assert.equal(first.status, 200);
    // The first body is not read yet, so that backup is still streaming.
    const second = await getBackup();
    assert.equal(second.status, 503);
    assert.deepEqual(await second.json(), { error: "backup_in_progress" });

    await first.arrayBuffer();
    assert.ok(await waitFor(() => tempDirsLeft().length === 0));
    const third = await getBackup();
    assert.equal(third.status, 200);
    await third.arrayBuffer();
    assert.ok(await waitFor(() => tempDirsLeft().length === 0));
  });

  test("a client that leaves mid-download frees the lock and the temp files", async () => {
    const controller = new AbortController();
    const res = await getBackup({ signal: controller.signal });
    assert.equal(res.status, 200);
    controller.abort();
    await res.arrayBuffer().catch(() => {});

    assert.ok(await waitFor(() => tempDirsLeft().length === 0), "temp directory removed");
    const next = await getBackup();
    assert.equal(next.status, 200);
    await next.arrayBuffer();
  });

  test("leaves the uploads directory as it found it", () => {
    assert.ok(existsSync(join(uploadsDir, ".logo-deadbeef.tmp")));
    assert.deepEqual(readdirSync(uploadsDir).sort(), [
      ".logo-deadbeef.tmp",
      "abc123.webp",
      "big.bin",
      "link.txt",
      "nested",
    ]);
  });
});
