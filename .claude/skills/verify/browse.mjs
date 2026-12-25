#!/usr/bin/env node
// Opens pages in Chromium at phone and desktop width and reports what a
// visitor would hit: HTTP errors, script errors, sideways scroll.
//
//   node .claude/skills/verify/browse.mjs <base-url> <out-dir> <path> [path ...]
//
// A path that should not answer 200 says so: /no-existe=404
// Writes one full-page screenshot per page and width to <out-dir>. Look at them.
// Exit 1 if anything was reported.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const [base, out, ...paths] = process.argv.slice(2);
if (!base || !out || !paths.length) {
  console.error("Usage: browse.mjs <base-url> <out-dir> <path> [path ...]");
  process.exit(2);
}
// require, not import: it also finds a global Playwright through NODE_PATH.
const { chromium } = createRequire(import.meta.url)("playwright");
mkdirSync(out, { recursive: true });
const origin = new URL(base).origin;
const browser = await chromium.launch();
let bad = 0;
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#9ab"/></svg>`;

async function check([name, width, height], arg) {
  const [path, expected = "200"] = arg.split("=");
  const page = await browser.newPage({ viewport: { width, height } });
  const problems = [];
  // Nothing leaves this machine. Catalogue photos get a stand-in, so layout is
  // measured with images; other hosts (chat, captcha) are dropped.
  await page.route((url) => url.origin !== origin, (route) =>
    new URL(route.request().url()).hostname === "img.liderpapel.com"
      ? route.fulfill({ contentType: "image/svg+xml", body: PHOTO })
      : route.abort(),
  );
  page.on("pageerror", (e) => problems.push(`script error: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.request().isNavigationRequest()) problems.push(`HTTP ${r.status()} ${r.url()}`);
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) problems.push(`console: ${m.text()}`);
  });
  const file = join(out, `${name}-${path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home"}.png`);
  try {
    const response = await page.goto(new URL(path, base).href, { waitUntil: "load", timeout: 15000 });
    if (String(response.status()) !== expected) problems.push(`HTTP ${response.status()}, expected ${expected}`);
    // Scroll through, or .reveal sections stay invisible in the screenshot.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(700);
    const wide = await page.evaluate(() => {
      const limit = document.documentElement.clientWidth;
      const over = document.documentElement.scrollWidth - limit;
      if (over <= 0) return null;
      const culprits = [...document.querySelectorAll("body *")]
        .filter((el) => el.getBoundingClientRect().right > limit + 0.5)
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].join(".")}`);
      return `page scrolls sideways by ${over}px: ${culprits.join(", ")}`;
    });
    if (wide) problems.push(wide);
    await page.screenshot({ path: file, fullPage: true });
  } catch (e) {
    problems.push(e.message.split("\n")[0]);
  }
  await page.close();
  console.log([`${problems.length ? "FAIL" : "OK  "}  ${name} ${path}  ${file}`, ...problems.map((p) => `      ${p}`)].join("\n"));
  bad += problems.length;
}

const jobs = [["phone", 375, 812], ["desktop", 1280, 900]].flatMap((size) => paths.map((path) => [size, path]));
await Promise.all(Array.from({ length: 4 }, async () => {
  while (jobs.length) await check(...jobs.shift());
}));
await browser.close();
process.exit(bad ? 1 : 0);
