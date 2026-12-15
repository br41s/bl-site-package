import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, open, readdir, rm, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

// A site backup for the maintenance agent (GET /api/site/backup): one .tar.gz
// holding a consistent copy of the database as `app.db`, every uploaded file
// under `uploads/`, and `backup.json` saying which release wrote it. Nothing
// regenerable goes in: no `_site*` build output, no `data/tmp` feed scratch.
//
// The archive is written to a temporary directory next to the database, never
// held in memory, and only then streamed. That is what lets the response carry
// its SHA-256 and Content-Length up front: the agent checks the file it kept
// against the hash before rotating out an older one. The directory sits beside
// DB_PATH because that is the one place the code already guarantees is outside
// every served directory (src/db/database.js refuses to start otherwise), and
// it is on the persistent volume, where /tmp on a shared host may be small.

export const TEMP_PREFIX = ".backup-";
// A temp directory left by a process killed mid-backup (a Passenger restart, a
// deploy) is swept by the next backup once it is this old. Long enough that a
// backup still running in a sibling process is never touched.
const STALE_TEMP_MS = 6 * 60 * 60 * 1000;
const BLOCK = 512;

// ── tar (POSIX ustar) ──────────────────────────────────────────────────────
// Regular files and directories only, which is all a backup holds. Written by
// hand rather than adding a dependency to a package every client runs: the
// format is a 512-byte header per entry, the bytes, zero padding to 512, and
// two zero blocks at the end. GNU tar, bsdtar and Python's tarfile read it.

function octal(value, width) {
  // width includes the trailing NUL.
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

// ustar keeps a path in two fields: name (100 bytes) and prefix (155), split
// at a "/". Upload names are short content hashes, so this never splits in
// practice; a path that fits neither way is refused rather than truncated.
function splitPath(path) {
  if (Buffer.byteLength(path) <= 100) return { name: path, prefix: "" };
  for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) {
    const prefix = path.slice(0, i);
    const name = path.slice(i + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100 && name) {
      return { name, prefix };
    }
  }
  return null;
}

export function tarHeader({ path, size, mtime, type }) {
  const parts = splitPath(path);
  if (!parts) throw new Error(`path too long for tar: ${path}`);
  if (size > 0o77777777777) throw new Error(`file too large for tar: ${path}`);
  const h = Buffer.alloc(BLOCK);
  h.write(parts.name, 0, 100, "utf8");
  h.write(type === "dir" ? "0000755\0" : "0000644\0", 100, 8, "ascii");
  h.write(octal(0, 8), 108, 8, "ascii"); // uid
  h.write(octal(0, 8), 116, 8, "ascii"); // gid
  h.write(octal(size, 12), 124, 12, "ascii");
  h.write(octal(Math.floor(mtime / 1000), 12), 136, 12, "ascii");
  h.write("        ", 148, 8, "ascii"); // checksum counts as spaces while summing
  h.write(type === "dir" ? "5" : "0", 156, 1, "ascii");
  h.write("ustar\0", 257, 6, "ascii");
  h.write("00", 263, 2, "ascii");
  h.write(parts.prefix, 345, 155, "utf8");
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
  return h;
}

function padding(size) {
  const rest = size % BLOCK;
  return Buffer.alloc(rest ? BLOCK - rest : 0);
}

// Exactly `size` bytes of an open file. A file that shrank since it was
// stat'ed is padded with zeros and one that grew is cut, so the archive stays
// readable either way; the header has already promised `size`.
async function* fileBytes(handle, size) {
  let sent = 0;
  if (size > 0) {
    for await (const chunk of handle.createReadStream({ start: 0, end: size - 1, autoClose: false })) {
      const piece = chunk.length > size - sent ? chunk.subarray(0, size - sent) : chunk;
      sent += piece.length;
      yield piece;
      if (sent >= size) break;
    }
  }
  if (sent < size) {
    console.warn(`[backup] file shrank while being archived; padded ${size - sent} bytes`);
    yield Buffer.alloc(size - sent);
  }
}

// Every regular file under `dir`, as paths relative to it. Symlinks are not
// followed (Dirent.isFile() is false for them): a link in uploads must never
// pull a file from elsewhere on the host into the archive. Hidden entries are
// skipped: they are the logo route's in-flight `.logo-*.tmp` files.
async function listFiles(dir) {
  const out = [];
  async function walk(current) {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (err) {
      if (err.code === "ENOENT") return;
      throw err;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) out.push(relative(dir, full).split(sep).join("/"));
    }
  }
  await walk(dir);
  return out.sort();
}

async function* tarEntries({ dbFile, uploadsDir, uploads, manifest }) {
  const now = Date.now();
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  yield tarHeader({ path: "backup.json", size: manifestBytes.length, mtime: now });
  yield manifestBytes;
  yield padding(manifestBytes.length);
  yield tarHeader({ path: "uploads/", size: 0, mtime: now, type: "dir" });

  const files = [{ path: "app.db", full: dbFile }].concat(
    uploads.map((rel) => ({ path: `uploads/${rel}`, full: join(uploadsDir, rel) })),
  );
  for (const file of files) {
    let handle;
    try {
      handle = await open(file.full, "r");
    } catch (err) {
      // Deleted since it was listed (the daily orphan cleanup): not an error.
      if (err.code === "ENOENT" && file.path !== "app.db") continue;
      throw err;
    }
    try {
      const info = await handle.stat();
      yield tarHeader({ path: file.path, size: info.size, mtime: info.mtimeMs });
      yield* fileBytes(handle, info.size);
      yield padding(info.size);
    } finally {
      await handle.close();
    }
  }
  yield Buffer.alloc(BLOCK * 2);
}

// ── the backup ─────────────────────────────────────────────────────────────

async function sweepStaleTemps(parent) {
  let names;
  try {
    names = await readdir(parent);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(TEMP_PREFIX)) continue;
    const full = join(parent, name);
    try {
      const info = await stat(full);
      if (Date.now() - info.mtimeMs > STALE_TEMP_MS) await rm(full, { recursive: true, force: true });
    } catch {
      // Gone already: nothing to sweep.
    }
  }
}

// Builds the archive in a fresh temp directory under `workParent` and returns
// where it is, with its size and SHA-256. The caller streams it and must call
// `cleanup()` whatever happens. `signal` aborts the work (the client left).
export async function createSiteBackup({ db, uploadsDir, workParent, version, signal }) {
  await sweepStaleTemps(workParent);
  const dir = await mkdtemp(join(workParent, TEMP_PREFIX));
  const cleanup = () => rm(dir, { recursive: true, force: true });
  try {
    // SQLite's online backup API, page by page between turns of the event
    // loop, so the site keeps answering. Never a file copy: with WAL the
    // recent writes live in app.db-wal, and a copy can catch a page mid-write.
    // A write from another connection restarts it, so the copy is always one
    // consistent state of the database.
    const dbFile = join(dir, "app.db");
    await db.backup(dbFile, {
      progress() {
        if (signal?.aborted) throw signal.reason ?? new Error("aborted");
      },
    });
    signal?.throwIfAborted();

    const uploads = await listFiles(uploadsDir);
    const manifest = {
      format: 1,
      app_version: version,
      created_at: new Date().toISOString(),
      uploads: uploads.length,
    };

    const archive = join(dir, "backup.tar.gz");
    const hash = createHash("sha256");
    let size = 0;
    const measure = new Transform({
      transform(chunk, _enc, done) {
        hash.update(chunk);
        size += chunk.length;
        done(null, chunk);
      },
    });
    await pipeline(
      Readable.from(tarEntries({ dbFile, uploadsDir, uploads, manifest }), { objectMode: false }),
      createGzip(),
      measure,
      createWriteStream(archive),
      { signal },
    );
    return { path: archive, size, sha256: hash.digest("hex"), uploads: uploads.length, cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

// bl-site-backup-YYYYMMDD-HHMMSS.tar.gz, in UTC.
export function backupFilename(date = new Date()) {
  const iso = date.toISOString(); // 2026-12-15T09:04:05.123Z
  const stamp = `${iso.slice(0, 10).replaceAll("-", "")}-${iso.slice(11, 19).replaceAll(":", "")}`;
  return `bl-site-backup-${stamp}.tar.gz`;
}
