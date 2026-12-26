#!/usr/bin/env node
// Starts this package on a throwaway database, for checking a change by hand
// or with browse.mjs. Never touches data/: DB and uploads live in a temp
// directory, removed on exit. No customer credentials reach the server.
//
//   node .claude/skills/verify/serve.mjs [--shop | --blank] [--set key=value ...]
//
// --shop  (default) invented catalogue client: src/build/fixtures/shoroban-like.js
// --blank fresh install, not configured: /panel redirects to /setup
// --set   any config key, e.g. --set site_style=calida
// PORT picks the port (default 4173). Panel password: verify-local
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const args = process.argv.slice(2);
const settings = [];
let blank = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--blank") blank = true;
  else if (args[i] === "--set" && /^\w+=/.test(args[i + 1] || "")) {
    const pair = args[++i];
    settings.push([pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]);
  } else if (args[i] !== "--shop") {
    console.error(`Unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

const dir = mkdtempSync(join(tmpdir(), "bl-verify-"));
// An allow-list, so a shell with SMTP, MONEI, OpenRouter or sFTP variables
// cannot make a local check send mail, charge or sync for real.
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  PORT: process.env.PORT || "4173",
  DB_PATH: join(dir, "app.db"),
  UPLOADS_DIR: join(dir, "uploads"),
};
Object.assign(process.env, { DB_PATH: env.DB_PATH, UPLOADS_DIR: env.UPLOADS_DIR });

const { default: db } = await import(join(root, "src/db/database.js"));
if (!blank) {
  const { seedShorobanLike } = await import(join(root, "src/build/fixtures/shoroban-like.js"));
  seedShorobanLike(db);
  // The one image host the CSP allows; browse.mjs answers it with a stand-in photo.
  for (const [table, column] of [["products", "image_url"], ["product_images", "url"]]) {
    db.exec(`UPDATE ${table} SET ${column} = replace(${column}, 'https://img.example/', 'https://img.liderpapel.com/')`);
  }
  settings.unshift(["panel_password", "verify-local"], ["jwt_secret", randomBytes(32).toString("hex")]);
}
const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
for (const pair of settings) put.run(...pair);
db.close();

const server = spawn(process.execPath, [join(root, "src/server.js")], { cwd: root, env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => {
  rmSync(dir, { recursive: true, force: true });
  process.exit(code ?? 1);
});
