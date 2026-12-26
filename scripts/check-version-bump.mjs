#!/usr/bin/env node
// Pre-merge version-bump check for bl-site-package (RELEASE.md step 2).
//
// Every PR that changes code must bump package.json's version before merge,
// or GET /api/site/status reports the same version forever and fleet drift
// detection (scripts/fleet-check.mjs, hermes bl_site_health) goes inert.
// This runs in CI as the "Version bump" job on every PR
// (.github/workflows/ci.yml) and can also be run by hand from the branch about
// to be merged. It used to be local-only, which is how one release shipped
// without a bump: CI was green, and nothing forced the script.
// Changes that never run on an instance are exempt: docs (*.md), .github/*,
// fleet/ (the manifest is read by fleet-check.mjs on a developer's machine),
// scripts/ (dev tooling — the smoke test, fleet-check, this gate), .claude/
// (Claude Code skills, kept out of the image by .dockerignore) and
// .env.example (a template nobody loads; dotenv reads .env).
// Bumping for those made fleet-check report every instance as out of date
// until it redeployed a change that could not affect it.
//
// Usage (from the branch about to be merged):
//   node scripts/check-version-bump.mjs
//
// Exit 0 = bump present or not needed; 1 = bump missing or backwards; 2 = cannot tell.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const BASE = "origin/main";

// If anything under scripts/ or fleet/ ever starts running on an instance —
// a bot, a cron job, a build step — take it out of this list, or changes to it
// will ship without a version bump and fleet-check will never notice them.
export function isDocsOnly(files) {
  return files.every(
    (f) =>
      f.endsWith(".md") ||
      f.startsWith(".github/") ||
      f.startsWith("fleet/") ||
      f.startsWith("scripts/") ||
      f.startsWith(".claude/") ||
      f === ".env.example",
  );
}

// Parses "1.2.3" into [1, 2, 3]. Returns null for anything it cannot read,
// so an unrecognised version is reported rather than silently ranked.
export function parseVersion(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version || "").trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// -1 / 0 / 1, or null if either side is unparseable.
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

// Pure verdict so the policy is testable without git:
// { ok, reason } — reasons: "no_changes", "docs_only", "bumped",
// "not_bumped", "regressed", "unreadable".
export function verdict({ changedFiles, baseVersion, headVersion }) {
  if (changedFiles.length === 0) return { ok: true, reason: "no_changes" };
  if (isDocsOnly(changedFiles)) return { ok: true, reason: "docs_only" };

  const order = compareVersions(headVersion, baseVersion);
  if (order === null) return { ok: false, reason: "unreadable" };
  if (order === 0) return { ok: false, reason: "not_bumped" };
  // A branch cut before main moved on bumps from a stale base and can land
  // *below* main. Checking only that the number changed let 1.5.0 -> 1.4.2
  // through, which would have taken the fleet's reported version backwards
  // and made every instance look out of date.
  if (order < 0) return { ok: false, reason: "regressed" };
  return { ok: true, reason: "bumped" };
}

function git(...args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

export function run() {
  try {
    git("fetch", "origin", "main", "--quiet");
  } catch {
    // Offline: compare against the last known origin/main rather than failing.
  }

  let changedFiles, baseVersion;
  try {
    changedFiles = git("diff", "--name-only", `${BASE}...HEAD`)
      .split("\n")
      .filter(Boolean);
    baseVersion = JSON.parse(git("show", `${BASE}:package.json`)).version;
  } catch (err) {
    console.error(`No se pudo comparar con ${BASE}: ${err.message}`);
    return 2;
  }
  const headVersion = JSON.parse(
    readFileSync(join(ROOT, "package.json"), "utf8"),
  ).version;

  const result = verdict({ changedFiles, baseVersion, headVersion });
  const messages = {
    no_changes: "Sin cambios respecto a origin/main.",
    docs_only: "Solo cambian documentos o herramientas de desarrollo (.md, .github/, fleet/, scripts/, .claude/, .env.example) — no hace falta bump.",
    bumped: `Bump presente: v${baseVersion} → v${headVersion}.`,
    not_bumped:
      `package.json sigue en v${headVersion} con cambios de código respecto a ` +
      `origin/main. Ejecuta 'npm version patch|minor|major' en esta rama ` +
      `antes de mergear — RELEASE.md paso 2.`,
    regressed:
      `package.json va en v${headVersion}, por DEBAJO de la v${baseVersion} de ` +
      `origin/main. Esta rama salió de un main más antiguo: trae los cambios ` +
      `('git merge origin/main'), resuelve la versión quedándote con la de ` +
      `main, y vuelve a bumpear.`,
    unreadable:
      `No se pudo comparar v${headVersion} con v${baseVersion}: alguna no tiene ` +
      `forma x.y.z. Revísalas a mano.`,
  };
  console.log((result.ok ? "OK  " : "FAIL  ") + messages[result.reason]);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(run());
}
