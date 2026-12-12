// The site keeps answering while it regenerates.
//
// A publish schedules a full Eleventy build of the catalogue (~14,500 product
// pages for a distributor-fed client, ~30s on their host). That build used to
// run inside the server's own process, and the event loop answered nothing
// until it was done: every request that arrived in the window — the agent's
// next read, the panel, a visitor's page — hung for the whole build. The
// agent's client timed out at 30s and retried, 10-23 times a day.
//
// This suite runs a REAL Eleventy build (no BL_SITE_DISABLE_REBUILD) and
// proves a request is served while it is in flight. It therefore writes the
// repo's _site/ from this suite's throwaway database, and Eleventy never
// deletes output, so its product pages linger there on a developer's machine
// until _site/ is cleared. _site/ is build output and every server boot
// regenerates it, so that is cosmetic.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// database.js resolves DB_PATH at import time and refuses to start if it lands
// in a served directory, so point it at a throwaway dir before anything that
// imports it is loaded. The build inherits it, so the child renders this
// database, not the developer's.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-rebuild-")), "app.db");

const express = (await import("express")).default;
const db = (await import("../db/database.js")).default;
const { scheduleRebuild, getBuildState, staleBuildDirs } = await import("./rebuild.js");

const root = join(import.meta.dirname, "../..");

// Enough product pages that the build is CPU-bound for about a second, which
// is what starved the event loop in-process. A dozen static pages finish
// before the request would notice; more than this only slows the suite.
const PRODUCTS = 600;

let server;
let baseUrl;

before(async () => {
  const insert = db.prepare(
    `INSERT INTO products (sku, slug, name, description, category, search_text, price_cents, stock_qty, source_fingerprint)
     VALUES (?, ?, ?, ?, 'Pruebas', '', 100, 1, 'fp')`,
  );
  db.transaction(() => {
    for (let i = 1; i <= PRODUCTS; i++) {
      insert.run(String(i), `${i}-producto`, `Producto ${i}`, `Descripción ${i}.`);
    }
  })();

  const app = express();
  app.get("/ping", (req, res) => res.json({ ok: true }));
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
});

// Which build directory _site points at, or null before the first build ever
// completes.
function liveBuild() {
  try {
    return readlinkSync(join(root, "_site"));
  } catch {
    return null;
  }
}

// The `_site.<pid>.<startedAt>` directories on disk, as names.
function buildDirsOf(pid) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(`_site.${pid}.`))
    .map((entry) => entry.name);
}

async function until(predicate, what, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("rebuild", () => {
  test("serves an HTTP request while an Eleventy build is in flight", async () => {
    assert.equal(getBuildState().building, false);
    const buildBefore = liveBuild();

    scheduleRebuild(0);
    await until(() => getBuildState().building, "the build to start");
    const buildStartedAt = Date.now();

    const requestStartedAt = Date.now();
    const res = await fetch(`${baseUrl}/ping`);
    const requestMs = Date.now() - requestStartedAt;

    assert.equal(res.status, 200);
    assert.equal(
      getBuildState().building,
      true,
      "the request should be answered before the build finishes",
    );

    await until(() => !getBuildState().building, "the build to finish");
    const buildMs = Date.now() - buildStartedAt;
    const state = getBuildState();
    assert.equal(state.ok, true, "the build itself should succeed");
    assert.ok(state.at, "a finished build records its time");
    // Served through the symlink, which the build repointed only once its own
    // fresh directory was complete — never at the directory being served.
    assert.ok(lstatSync(join(root, "_site")).isSymbolicLink(), "_site is a symlink");
    const live = liveBuild();
    assert.match(live, /^_site\.\d+\.\d+$/, `_site should name a build directory, got ${live}`);
    assert.notEqual(live, buildBefore);
    assert.ok(
      existsSync(join(root, "_site", "productos", `${PRODUCTS}-producto.html`)),
      "the build rendered the product pages it was seeded with",
    );

    // In-process, the request took as long as the build had left to run
    // (measured: 1357ms of a 1368ms build). Out of process it takes
    // milliseconds, whatever the build takes; half is a loose bound so a busy
    // CI runner does not fail it.
    assert.ok(
      requestMs < buildMs / 2,
      `request took ${requestMs}ms during a ${buildMs}ms build`,
    );
  });

  test("publishes during a build coalesce into exactly one more build", async () => {
    const previous = getBuildState().at;
    const buildBefore = liveBuild();
    scheduleRebuild(0);
    await until(() => getBuildState().building, "the build to start");

    // Several writes while building coalesce into a single follow-up build.
    scheduleRebuild(0);
    scheduleRebuild(0);
    scheduleRebuild(0);

    // The queued build starts the instant the first one ends, so "building"
    // never reads false in between; count finished builds by their timestamps
    // instead, and keep watching a little longer to catch any third one.
    const finished = new Set();
    const deadline = Date.now() + 60_000;
    let quietSince = null;
    while (Date.now() < deadline) {
      const { at, building } = getBuildState();
      if (at && at !== previous) finished.add(at);
      if (!building && quietSince === null) quietSince = Date.now();
      if (building) quietSince = null;
      if (quietSince !== null && Date.now() - quietSince > 500) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    assert.equal(getBuildState().building, false);
    assert.equal(finished.size, 2, `builds finished: ${[...finished].join(", ")}`);
    // Each build gets its own directory, so the live link moves every time.
    // The directories both builds left behind are cleaned up afterwards —
    // asynchronously, so poll for it rather than expecting it on the spot.
    const live = liveBuild();
    assert.notEqual(live, buildBefore);
    await until(
      () => buildDirsOf(process.pid).every((name) => name === live),
      "the previous build directory to be cleaned up",
      10_000,
    );
  });

  test("a failed build reports ok=false and does not block the next one", async () => {
    // The child inherits the environment at spawn time, so a Node option
    // that NODE_OPTIONS refuses makes it exit 9 before Eleventy loads — a
    // failure with no database or filesystem side effects. It fails within
    // milliseconds, too fast for a poll on `building` to catch (it did not,
    // on CI), so the test watches the recorded outcome instead.
    const previous = getBuildState().at;
    process.env.NODE_OPTIONS = "--nonexistent-option";
    try {
      scheduleRebuild(0);
      await until(() => getBuildState().at !== previous, "the failing build to finish");
    } finally {
      delete process.env.NODE_OPTIONS;
    }
    const failed = getBuildState();
    assert.equal(failed.ok, false);
    assert.equal(failed.building, false);

    // The next build is not blocked by the failure.
    scheduleRebuild(0);
    await until(() => getBuildState().at !== failed.at, "the next build to finish");
    assert.equal(getBuildState().ok, true);
    assert.equal(getBuildState().building, false);
  });

  test("staleBuildDirs decides which old build directories can be deleted", () => {
    // Pure function, no build needed: these are the rules cleanup follows in
    // the server, where a wrong answer either leaks a directory forever or
    // deletes one another live process is writing.
    const now = 1_000_000_000;
    const staleMs = 60_000;
    const pid = 4242;
    const alive = new Set([pid, 1]); // this process, and one other
    const isAlive = (p) => alive.has(p);
    const dir = (name, mtimeMs = now) => ({ name, isDirectory: true, mtimeMs });

    const entries = [
      dir("_site.1.5000"), // the live one: kept even though it looks old
      dir(`_site.${pid}.${now - 10}`), // this process's earlier build: finished
      dir(`_site.9.${now - 10}`), // its process is gone
      dir(`_site.1.${now - 10}`), // another process, recently started
      dir(`_site.1.${now - staleMs - 1}`), // another process, too old to be building
      dir("_site.a", now), // previous version's slot, just recreated
      dir("_site.b", now - staleMs - 1), // previous version's slot, old
      dir("_site.legacy.123", now - staleMs - 1), // moved-aside real directory
      { name: "_site.9.9.link", isDirectory: false, mtimeMs: now }, // in-flight link
      { name: "_site", isDirectory: false, mtimeMs: now }, // the live symlink
      dir("site", now - staleMs - 1), // not build output
    ];

    assert.deepEqual(
      staleBuildDirs(entries, { live: "_site.1.5000", now, pid, isAlive, staleMs }),
      [
        `_site.${pid}.${now - 10}`,
        `_site.9.${now - 10}`,
        `_site.1.${now - staleMs - 1}`,
        "_site.b",
        "_site.legacy.123",
      ],
    );
  });

  test(
    "two server processes building at once cannot wipe the live site",
    { timeout: 120_000 },
    async () => {
      // The 2026-12-12 shoroban.com incident: a Passenger restart left two
      // server processes alive, each running the build rebuild.js starts on
      // boot. With two fixed slots both chose the same idle one; the first
      // published it, the second's child was still wiping and rewriting that
      // directory, and the live site was served half-written (sitemap only,
      // every page 404). A fresh directory per build makes that impossible.
      //
      // The helper installs the same SIGTERM handler as src/server.js and runs
      // buildOnStartup() once against this suite's database; B is killed the
      // way Passenger kills the process it stops mid-build.
      const helper = join(root, "src/build/fixtures/build-once.mjs");
      const startProcess = () =>
        spawn(process.execPath, [helper], {
          cwd: root,
          env: { ...process.env },
          stdio: ["ignore", "inherit", "inherit"],
        });
      const exitOf = (proc) =>
        new Promise((resolve) => proc.on("exit", (code, signal) => resolve({ code, signal })));

      const a = startProcess();
      const aExit = exitOf(a);
      // A's directory exists and Eleventy has begun writing into it: from here
      // on, a second build into the same directory would be destroying output.
      await until(
        () =>
          buildDirsOf(a.pid).some((name) => readdirSync(join(root, name)).length > 0),
        "process A to start writing its build directory",
      );

      const b = startProcess();
      const bExit = exitOf(b);

      const aResult = await aExit;
      assert.equal(aResult.code, 0, "the first process builds and publishes");

      if (b.exitCode === null) b.kill("SIGTERM");
      const bResult = await bExit;

      // B only publishes if it finished before the kill (a very fast machine);
      // otherwise it must still be writing its own private directory.
      if (bResult.code !== 0) {
        assert.ok(
          !liveBuild().startsWith(`_site.${b.pid}.`),
          `the killed process published ${liveBuild()}; the live site would be half-written`,
        );
      }
      for (const file of ["index.html", "404.html", "sitemap.xml", `productos/${PRODUCTS}-producto.html`]) {
        assert.ok(
          existsSync(join(root, "_site", file)),
          `the live site is missing ${file} (it points at ${liveBuild()})`,
        );
      }
    },
  );
});
