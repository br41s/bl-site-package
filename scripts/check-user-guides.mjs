#!/usr/bin/env node
// Pre-merge check: the customer guide is edited in both languages at once.
// INSTRUCCIONES-CLIENTE.md (Spanish) and USER-GUIDE.md (English) are published together as PDFs
// on biglobster.top; a PR that changes one and not the other would publish two guides that
// disagree. scripts/user-guides.test.mjs checks that their structure matches; this checks that
// a change to the text of one reaches the other. Runs in CI on pull requests only.
import { execFileSync } from "node:child_process";

export const GUIDES = ["INSTRUCCIONES-CLIENTE.md", "USER-GUIDE.md"];

// null when fine, else the message naming the file left behind. `onBase`: the guides main already
// has; a PR that adds a guide (as the one that created USER-GUIDE.md did) has nothing to keep in step.
export function verdict(changedFiles, onBase = GUIDES) {
  if (!GUIDES.every((f) => onBase.includes(f))) return null;
  const changed = GUIDES.filter((f) => changedFiles.includes(f));
  if (changed.length !== 1) return null;
  const missing = GUIDES.find((f) => f !== changed[0]);
  return `${changed[0]} cambia y ${missing} no: la guía de usuario se actualiza en los dos idiomas en el mismo PR.`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = execFileSync("git", ["diff", "--name-only", "origin/main...HEAD"], { encoding: "utf8" })
    .split("\n").filter(Boolean);
  const onBase = GUIDES.filter((f) => {
    try {
      execFileSync("git", ["cat-file", "-e", `origin/main:${f}`], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  });
  const problem = verdict(files, onBase);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  console.log("Guías de usuario: en orden.");
}
