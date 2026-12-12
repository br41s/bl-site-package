import { spawn } from "node:child_process";
import {
  lstatSync,
  promises as fsp,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DB_PATH } from "../db/database.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "../..");
const childEntry = join(__dirname, "eleventy-child.js");

// _site/ — what express.static serves — is a symlink to a build directory, and
// every build gets its own fresh one (`_site.<pid>.<startedAt>`), so two builds
// can never write the same directory.
//
// They did on 2026-12-12: on shoroban.com two server processes alive at once
// (a Passenger restart overlap) both chose the same fixed slot, one published
// it, and the other's child wiped and rewrote it while live — the site was
// left half-written (sitemap only, every page 404). Eleventy writes each file
// in place, so a build must also never touch the directory being served.
// Publishing is rename(2) over the symlink, atomic, so every request sees the
// whole old site or the whole new one; old directories are removed
// afterwards, asynchronously, and never one another process may be writing.
// Building from empty also means a deleted post or product disappears from
// the site, which writing in place never did.
//
// Directory names are stored relative in the link so a checkout can move.
const liveLink = join(root, "_site");

function liveBuild() {
  try {
    return readlinkSync(liveLink);
  } catch {
    return null; // no _site yet, or a real directory from an older version
  }
}

function publish(name) {
  // The temp name is unique per build: a shared one is itself racy between
  // two processes publishing at the same time.
  const tmp = join(root, `${name}.link`);
  rmSync(tmp, { force: true });
  symlinkSync(name, tmp);
  let existing = null;
  try {
    existing = lstatSync(liveLink);
  } catch {}
  if (existing?.isDirectory()) {
    // An instance upgraded from a version that had a real _site/ directory:
    // it cannot be replaced by a rename until it is out of the way. No
    // synchronous recursive delete here — the cleanup below removes it later.
    renameSync(liveLink, join(root, `_site.legacy.${Date.now()}`));
  }
  renameSync(tmp, liveLink);
}

// A build that never finishes would leave `building` true for the life of
// the process and every later publish silently queued behind it. Ten
// minutes is many times the ~30s a catalogue client's build takes.
const BUILD_TIMEOUT_MS = 10 * 60_000;

// A build directory older than the watchdog, plus a margin, has either
// finished or been killed by it: nothing can still be writing into it.
const STALE_BUILD_MS = BUILD_TIMEOUT_MS + 5 * 60_000;

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM"; // alive, just not ours to signal
  }
}

// Which entries of the app root are old build output that can be deleted.
// entries: [{ name, isDirectory, mtimeMs }].
export function staleBuildDirs(entries, { live, now, pid, isAlive, staleMs }) {
  const stale = [];
  for (const { name, isDirectory, mtimeMs } of entries) {
    if (!name.startsWith("_site.")) continue;
    // Symlinks are another process's in-flight *.link, or anything else that
    // is not a build directory; never touch them.
    if (!isDirectory) continue;
    if (name === live) continue;

    const match = /^_site\.(\d+)\.(\d+)$/.exec(name);
    if (match) {
      // This process runs one build at a time, so its own earlier directories
      // are finished; another process's are old once it is gone or its build
      // started too long ago to still be running.
      const owner = Number(match[1]);
      const startedAt = Number(match[2]);
      if (owner === pid || !isAlive(owner) || startedAt < now - staleMs) stale.push(name);
    } else if (mtimeMs < now - staleMs) {
      // Legacy _site.a / _site.b / _site.legacy.*: a process still on the
      // previous version may be building into one right now, and it recreated
      // that directory when its build started, so only age can tell.
      stale.push(name);
    }
  }
  return stale;
}

// Fire-and-forget cleanup: never delays a build's resolve(), never fails one.
// fs.promises.rm rather than the sync call: a catalogue build is ~20,000
// files, and a synchronous delete would block the event loop.
async function removeStaleBuildDirs() {
  try {
    const entries = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      try {
        const stats = lstatSync(join(root, entry.name));
        entries.push({ name: entry.name, isDirectory: stats.isDirectory(), mtimeMs: stats.mtimeMs });
      } catch {
        // Raced with another process's cleanup; nothing to decide.
      }
    }
    const stale = staleBuildDirs(entries, {
      live: liveBuild(),
      now: Date.now(),
      pid: process.pid,
      isAlive: isProcessAlive,
      staleMs: STALE_BUILD_MS,
    });
    for (const name of stale) {
      try {
        await fsp.rm(join(root, name), { recursive: true, force: true });
      } catch (err) {
        console.error("[BUILD] could not remove old build", name, err.message);
      }
    }
  } catch (err) {
    console.error("[BUILD] could not clean up old builds:", err.message);
  }
}

// The child in flight, for stopBuild().
let current = null;

let debounceTimer = null;
let building = false;
let rebuildQueued = false;

// Outcome of the last rebuild, exposed through GET /api/site/status.
//
// A failed background rebuild used to be invisible from outside: runBuild
// swallows the Eleventy error into console.error, so the site simply kept
// serving the previous _site/ and the only external symptom was "publish
// drift" — a post the API calls published that 404s on the built site.
//
// In-memory rather than a state file or a config row, because that is the
// truthful lifetime: _site/ is not in the persistent volume (see zbpack.json)
// and is regenerated by buildOnStartup() on every boot, so a build result from
// a previous process says nothing about the tree being served now. A config
// row would also be worse than useless here — setConfig() calls
// scheduleRebuild(), so recording a build would schedule another one.
let lastBuild = { at: null, ok: null };

export function getBuildState() {
  return { ...lastBuild, building };
}

// The build runs in a separate Node process, never in this one.
//
// It used to be `new Eleventy(...).write()` right here, and for a catalogue
// client that is ~14,500 product pages rendered in the server's own event
// loop: around 30s on a client's host during which the process answered no
// HTTP request at all. The Product Sheet Writer agent publishes a sheet and
// immediately reads the next one; that read landed inside the build window
// and timed out (30s), 10-23 times a day. The panel and every visitor whose
// request arrived in that window waited just the same.
//
// A child process rather than a worker thread because it is the plainer of
// the two: it is `npm run build` with an exit code, it needs nothing from the
// server process but the environment (DB_PATH, which site/_data/* opens on
// import — SQLite is in WAL mode, so the build reads while the API keeps
// writing), and an Eleventy crash or out-of-memory kills the build, not the
// site. process.execPath is whichever Node is running the server, so it is
// the same binary under Passenger on a Plesk host and under the Dockerfile on
// Zeabur. Memory: the build's transient peak is the same as it was
// in-process; what is added is only this process's resting footprint.
function runBuild() {
  building = true;
  return new Promise((resolve) => {
    let ok = true;
    let settled = false;

    // "error" (spawn itself failed) may or may not be followed by "close",
    // so both paths funnel through one idempotent finish.
    const finish = () => {
      if (settled) return;
      settled = true;
      lastBuild = { at: new Date().toISOString(), ok };
      building = false;
      // Every build, success or failure, clears out the directories earlier
      // builds left behind. Not awaited: it must not delay resolve() or the
      // queued rebuild.
      void removeStaleBuildDirs();
      resolve();
      if (rebuildQueued) {
        rebuildQueued = false;
        runBuild();
      }
    };

    // The child gets the database by absolute path, not by re-resolving
    // DB_PATH against its own cwd: the default is relative ("./data/app.db"),
    // and a server started from any directory but the repo root would
    // otherwise have its build create a fresh empty database, render an empty
    // site and exit 0. The flag keeps the child from ever scheduling a build
    // of its own — its data providers import database.js, which imports this
    // module, and one setConfig() at build time would spawn a grandchild.
    const env = { ...process.env, DB_PATH, BL_SITE_DISABLE_REBUILD: "1" };

    const name = `_site.${process.pid}.${Date.now()}`;
    let child;
    try {
      child = spawn(process.execPath, [childEntry, join(root, name)], {
        cwd: root,
        env,
        stdio: ["ignore", "inherit", "inherit"],
      });
    } catch (err) {
      // spawn() throws synchronously for some errnos (fork ENOMEM among them)
      // rather than emitting "error"; without this the rejection would be
      // unhandled from the debounce timer and take the server down.
      ok = false;
      console.error("[BUILD] could not start the Eleventy build:", err.message);
      finish();
      return;
    }
    current = child;
    const watchdog = setTimeout(() => {
      console.error(`[BUILD] Eleventy rebuild still running after ${BUILD_TIMEOUT_MS}ms, killing it`);
      child.kill("SIGKILL");
    }, BUILD_TIMEOUT_MS);

    child.on("error", (err) => {
      ok = false;
      console.error("[BUILD] could not start the Eleventy build:", err.message);
      finish();
    });
    child.on("close", (code, signal) => {
      clearTimeout(watchdog);
      current = null;
      if (settled) return;
      if (code !== 0) {
        ok = false;
        // The child already printed the Eleventy error to our stderr.
        console.error(`[BUILD] Eleventy rebuild failed (${signal ?? `exit ${code}`})`);
      } else {
        try {
          publish(name);
        } catch (err) {
          ok = false;
          console.error("[BUILD] built but could not repoint _site:", err.message);
        }
      }
      finish();
    });
  });
}

// Debounces rapid successive content writes (e.g. multiple setConfig calls
// in one panel save, or a chat-agent edit session) into a single rebuild.
//
// BL_SITE_DISABLE_REBUILD=1 turns it off, for tests only. Any test that
// exercises a write path lands here 400ms later and kicks off a real Eleventy
// build of the whole catalogue — see the workaround comment in
// src/api/site.test.js, which avoids setConfig() for exactly this reason. That
// dodge stops working once the thing under test is a publish, so the escape
// hatch is explicit rather than another test tiptoeing around it. Never set
// this in a deployment: the site would stop regenerating and every panel edit
// would silently fail to appear.
export function scheduleRebuild(delayMs = 400) {
  if (process.env.BL_SITE_DISABLE_REBUILD === "1") return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    if (building) rebuildQueued = true;
    else runBuild();
  }, delayMs);
}

// _site/ isn't in the persistent volume (only data/ is, see zbpack.json),
// so it's always regenerated fresh from the DB on boot.
export async function buildOnStartup() {
  await runBuild();
}

// Node does not forward signals to children, so a server stopped mid-build
// would leave the child running: on a Plesk host, still writing its build
// directory after the process is gone. server.js calls this from its signal
// handlers.
export function stopBuild() {
  current?.kill("SIGKILL");
}
