import express from "express";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import db, { getConfig } from "../db/database.js";
import { requireAuth } from "../middleware/auth.js";
import loadI18n from "../i18n/load-i18n.js";

// GET /api/agent/v1/manifest — what an agent may do on this site.
//
// The agents (hermes-sandbox `plugins/site`, the bl-site adapter) used to infer
// features from the version number ("revisions need >= 1.8.0"). This answers
// the same questions directly, in the shape every platform adapter returns
// (docs/platform-agnostic-agents.md §4.1), so a prompt can ask "does this site
// keep revisions?" whether it runs on bl-site-package, WordPress or Shopify.
//
// Authenticated like /api/site/status: nothing here is secret, but it is the
// panel's own description of the instance, not something a visitor needs.
// Booleans and labels only, never config values beyond the public site_url.

const router = express.Router();

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_VERSION = JSON.parse(
  readFileSync(join(__dirname, "../../package.json"), "utf8"),
).version;

export const CONTRACT_VERSION = "1";

// The four editable pages, with the route they live on in the default language.
// A page whose title is empty still answers 200 ("Página en construcción"), so
// agents must not link it: `configured` says which ones are real.
const PAGES = [
  { key: "index", route: "/", titleKey: "page_index_title" },
  { key: "quienes", route: "/quienes-somos", titleKey: "page_quienes_title" },
  { key: "servicios", route: "/servicios", titleKey: "page_servicios_title" },
  { key: "contacto", route: "/contacto", titleKey: "page_contacto_title" },
];

function hasCatalogue() {
  const { count } = db
    .prepare("SELECT COUNT(*) AS count FROM products WHERE active = 1 AND feed_active = 1")
    .get();
  return count > 0;
}

export function buildManifest() {
  const i18n = loadI18n();
  const live = (i18n.languages || []).map((l) => l.code);
  const catalogue = hasCatalogue();

  return {
    contract: CONTRACT_VERSION,
    platform: "bl-site",
    version: APP_VERSION,
    site_url: (getConfig("site_url") || "").replace(/\/+$/, "") || null,
    languages: { default: i18n.default, live },
    capabilities: {
      posts: "rw",
      pages: "rw",
      media: "w",
      redirects: "rw",
      products: catalogue ? "r" : "none",
      // Every PUT /api/blog/posts/:id stores the body it replaced (panel →
      // Blog → Historial) and honours base_hash.
      revisions: "native",
      // PUT /api/blog/posts/:id takes google_noindex (hide a post from Google).
      hide_from_google: true,
      // Every write to a page text or the Servicios blocks keeps the value it
      // replaced (panel → Mi sitio → Páginas → Historial de cambios). POST
      // /api/site/texts takes an optional `author` for that history.
      page_revisions: "native",
      conditional_write: true,
      propose_edit: true,
      // formatContent keeps an agent's inline <svg> infographic.
      inline_svg: true,
      // The site machine-translates posts and page texts into its other live
      // languages itself (POST /api/blog/posts/:id/translate).
      translations: live.length > 1 ? "site" : "none",
      // guide-buy links get the current price written at build time.
      buy_buttons: catalogue ? "build" : "none",
      // test:true on /api/contact and /api/reservations (daily maintenance).
      test_mode: true,
      publish_modes: ["live", "draft"],
      // POST /api/auth/password, signed in: Hermes' password page replaces the panel password.
      panel_password_change: true,
    },
    pages: PAGES.map((p) => ({
      key: p.key,
      route: p.route,
      configured: p.key === "index" || Boolean((getConfig(p.titleKey) || "").trim()),
    })),
    routes: {
      blog: "/blog",
      products: catalogue ? "/productos/" : null,
    },
  };
}

router.get("/v1/manifest", requireAuth, (req, res) => {
  res.json(buildManifest());
});

export default router;
