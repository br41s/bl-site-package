// Every layout in the registry must have what base.njk and index.njk include
// for it, and every sheet it links must exist. A layout added to LAYOUTS
// without its partials would otherwise only fail at build time, on the one
// deploy that picks it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { LAYOUTS } from "./layouts.js";

const root = join(import.meta.dirname, "..", "..");

test("every non-Clásico layout has its nav, footer and home partials", () => {
  for (const id of Object.keys(LAYOUTS).filter((id) => id !== "clasico")) {
    for (const part of ["nav", "footer", "home"]) {
      const file = join(root, "site/_includes", `${part}-${id}.njk`);
      assert.ok(existsSync(file), `${id}: missing ${part}-${id}.njk`);
    }
  }
});

test("every sheet a layout links exists under web/", () => {
  for (const [id, info] of Object.entries(LAYOUTS)) {
    for (const href of info.sheets) {
      assert.ok(existsSync(join(root, "web", href)), `${id}: missing web${href}`);
    }
  }
});
