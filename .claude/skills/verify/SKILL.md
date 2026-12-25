---
name: verify
description: "Check a change to bl-site-package by running the real site on a throwaway database and trying to break it. Use before committing, or calling done, any change to what the site, the panel, the API or the build does. Not for docs or tests alone."
user-invocable: true
---

This ships to paying customers: a green `npm test` is not enough. Run from the repo root.

1. **Tests and server.** `npm ci` if `node_modules` is missing. Run `npm test`, and start the
   site as a background task:
   `node .claude/skills/verify/serve.mjs` (http://localhost:4173, panel password `verify-local`).
   It is an invented catalogue client with B2B, shipping zones, transfer and blog, in Clásico.
   `--set site_style=calida` (any config key) switches an option on; `--blank` is a fresh
   install, for `/setup`. It never touches `data/` and passes no credentials on.
   One instance at a time: every one repoints the same `_site`.
2. **Look at it.** `node .claude/skills/verify/browse.mjs http://localhost:4173 <scratch dir> / /productos/ /no-existe=404`
   with the pages you changed. It reports HTTP and script errors and sideways scroll, at phone and
   desktop width and at the widths between where layouts break. Then open the screenshots: it cannot see something ugly. Needs Playwright.
   Changed a shared template or `style.css`? Repeat per affected `site_style`.
3. **Try to break it.** Do what the change is for, end to end (curl for the API, a short
   Playwright script for clicks), then the cases that fit:
   - empty, huge, or wrong-type input; `<script>` and `"` in customer text
   - the same request twice, and two at once
   - no session, a B2B session where a panel one is needed
   - the option off: a client who switches nothing on must see no change
   - default language and a second one (`site_languages`); light and dark theme
   - content written through the API: is it on the built page after the rebuild?
   - catalogue: out of stock, hidden product, empty category
4. **Stop the server** (its own task only) and report what you ran and what it showed, with the
   error text of anything that failed. Say what you did not check: real mail, MONEI,
   OpenRouter, Chatwoot and the sFTP feed are never reached from here. Tell a bug the change
   caused from one already on `main` (check it there); report the second, do not slip a fix in.

After a deploy, `scripts/smoke-test.sh <url>` checks the live instance.

## Keep this skill getting better

When a bug gets past these steps, or a step here is wrong, fix this folder in the same PR: a
check in `browse.mjs` if a script can catch it, else one line in step 3. Only for something that
really happened, and replace or delete lines that stopped earning their place.
