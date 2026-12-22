import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { scheduleRebuild } from "../build/rebuild.js";
import { hashContent, normalizeForSearch } from "../utils/text.js";

// Config keys exposed to the public site (GET /api/site/config and the
// Eleventy build-time data file, site/_data/site.js, both read this list).
export const PUBLIC_CONFIG_KEYS = [
  "company_name",
  "sector",
  "site_url",
  // Google Search Console ownership token, rendered as a
  // <meta name="google-site-verification"> in every page's <head>.
  "google_site_verification",
  "page_index_title",
  "page_index_subtitle",
  "page_index_desc",
  "page_index_body",
  // Up to three short lines shown as check chips under the hero buttons; only
  // the Cálida style renders them (DESIGN.md §5.2). Optional.
  "page_index_highlights",
  "page_index_image",
  "page_index_image_alt",
  "page_quienes_title",
  "page_quienes_subtitle",
  "page_quienes_desc",
  "page_quienes_image",
  "page_quienes_image_alt",
  "page_servicios_title",
  "page_servicios_subtitle",
  "page_servicios_desc",
  "page_servicios_image",
  "page_servicios_image_alt",
  "page_contacto_title",
  "page_contacto_subtitle",
  "page_contacto_desc",
  "page_contacto_image",
  "page_contacto_image_alt",
  "page_blog_title",
  "page_blog_subtitle",
  "logo_ext",
  "ai_model",
  "image_model",
  "whatsapp_number",
  // Feature flag for the rented AI assistant add-on (WhatsApp and/or web chat);
  // "1" = on, default off. Gates the AI sections of the legal pages.
  "whatsapp_bot_enabled",
  // The web-chat widget's keys (chat_widget_base_url, chat_widget_website_token)
  // are not here on purpose: env wins over them (src/chat-widget.js), so the
  // build reads them through that resolver, and the unauthenticated
  // GET /api/site/config does not list them.
  "legal_name",
  "legal_id",
  "legal_address",
  "legal_email",
  // Registro Mercantil inscription (LSSI art. 10), the delivery options/costs a
  // distance sale must state before the order (TRLGDCU art. 97), and whether
  // the business takes part in consumer arbitration (Ley 7/2017). Free text
  // the business writes; rendered on the legal pages and the cart.
  "legal_registry",
  "sales_shipping_text",
  // Delivery zones and their price, JSON (src/shipping.js). Empty = no zone
  // selector at checkout. Public: the build renders it into the cart.
  "shipping_zones",
  // Optional blocks of /servicios, JSON (src/content/servicios-blocks.js).
  "servicios_blocks",
  "legal_adr",
  // Business profile for local SEO (LocalBusiness JSON-LD + contact page).
  // All optional; empty ones are omitted from the structured data.
  "biz_type",
  "biz_street",
  "biz_city",
  "biz_postal_code",
  "biz_region",
  "biz_country",
  "biz_phone",
  "biz_geo_lat",
  "biz_geo_lng",
  "biz_hours",
  "biz_price_range",
  "biz_facebook",
  "biz_instagram",
  // Appearance settings, all optional — empty means "use the built-in default"
  // (see src/api/site.js for the accepted values of each).
  "accent_color",
  "radius_style",
  "theme_default",
  "hero_density",
  // "1" puts the "Pedido a pedido" animation + game in the homepage hero.
  "hero_game",
  // Look of the public site: "calida" (DESIGN.md) or "" / "clasico" (the
  // original look). The wizard writes "calida" on a new install; an existing
  // deploy keeps the empty value, and with it its look, until the admin
  // switches in the panel.
  "site_style",
  // site_languages = comma-separated language codes in display order, e.g.
  // "de,es,en", empty = one language; default_language = code of the
  // language served without prefix, empty = "es".
  "site_languages",
  "default_language",
  // Cloudflare Turnstile site key — public by design, it's meant to be
  // embedded in the page. The paired secret key (turnstile_secret_key) is
  // deliberately NOT in this list; see src/turnstile.js.
  "turnstile_site_key",
  // B2B area on/off ("1"/"0", default off). Public because the build needs it
  // to decide whether /profesionales exists and whether the catalogue banner
  // links to it. The discounts themselves are NOT public: they are served only
  // to a signed-in B2B account (GET /api/b2b/me, src/api/b2b.js).
  "b2b_enabled",
  // Pay-by-transfer details, shown to a retail customer once they place a
  // reservation (src/api/reservations.js). Public on purpose: every buyer is
  // shown them anyway, and the build needs to know whether they are set to
  // word the cart and the terms page. Empty IBAN = transfer off.
  "bank_holder",
  "bank_iban",
  "bank_bic",
  // Shop landing blocks (the merchandising strip at the top of /productos/).
  // One flat key per setting, matching the page_* convention — the config
  // table has no list semantics and nothing else in it holds JSON.
  //
  // Every block: _enabled ("1"/"0"), _title, _limit. Blocks whose picks can be
  // curated also get _mode ("auto"/"manual") and _items (newline-separated
  // SKUs or slugs). "vendidos" and "novedades" are auto-only: pinning a
  // best-seller by hand would be a lie, and a hand-picked "new arrival" is
  // just a featured product. See site/_data/shopBlocks.js.
  //
  // shop_blocks_order is the one setting about the strip rather than about a
  // block: block names, top to bottom. Anything it omits still renders, after
  // the ones it names, in the order src/content/shop-blocks.js declares.
  "shop_blocks_order",
  "shop_vendidos_enabled",
  "shop_vendidos_title",
  "shop_vendidos_limit",
  "shop_destacados_enabled",
  "shop_destacados_title",
  "shop_destacados_limit",
  "shop_destacados_mode",
  "shop_destacados_items",
  "shop_novedades_enabled",
  "shop_novedades_title",
  "shop_novedades_limit",
  "shop_categorias_enabled",
  "shop_categorias_title",
  "shop_categorias_limit",
  "shop_categorias_mode",
  "shop_categorias_items",
  "shop_marcas_enabled",
  "shop_marcas_title",
  "shop_marcas_limit",
  "shop_marcas_mode",
  "shop_marcas_items",
];

// Absolute, normalized path to the SQLite file. Default lives in ./data/app.db;
// on hosts where the web docroot is the app root (e.g. Plesk), point DB_PATH
// outside it (see RELEASE.md). The DB holds the panel password (plaintext), the
// JWT secret, the client's OpenRouter key and contact messages — it must never
// be reachable over HTTP.
export const DB_PATH = resolve(process.env.DB_PATH || "./data/app.db");

// Defense-in-depth: refuse to even OPEN the DB if it resolves inside a directory
// this app serves over HTTP. Runs before new Database() so a misconfigured
// deploy never writes the sensitive file into a served dir. We can't see an
// upstream nginx docroot from here (the Plesk leak was nginx serving the app
// root directly — fixed structurally by pointing the docroot at public/), but
// the unambiguously-wrong case — DB_PATH inside _site/, web/, public/ or
// data/uploads/ — is caught here. The Zeabur default (./data/app.db) is inside
// none of these, so this never false-positives on a correct deploy.
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const servedDirs = [
  join(appRoot, "web"),
  join(appRoot, "public"),
  join(appRoot, "data", "uploads"),
];
// _site/ is served too, and so is every build directory it points at — but
// those names change on every build (see src/build/rebuild.js), so they are
// matched by shape: the first segment of the path is `_site` or `_site.<anything>`.
const relDb = relative(appRoot, DB_PATH);
const dbTopSegment = relDb.split(sep)[0];
const insideSite =
  !relDb.startsWith("..") &&
  !isAbsolute(relDb) &&
  (dbTopSegment === "_site" || dbTopSegment.startsWith("_site."));
if (insideSite || servedDirs.some((d) => DB_PATH === d || DB_PATH.startsWith(d + sep))) {
  console.error(
    `\n🚨 SECURITY: DB_PATH resolves inside a web-served directory:\n   ${DB_PATH}\n` +
      `   The database would be downloadable over HTTP. Set DB_PATH to a path\n` +
      `   OUTSIDE the web document root (see RELEASE.md). Refusing to start.\n`,
  );
  process.exit(1);
}

mkdirSync(dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    content TEXT NOT NULL,
    excerpt TEXT,
    status TEXT DEFAULT 'draft',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS config_i18n (
    key TEXT NOT NULL,
    lang TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (key, lang)
  );

  -- The value a content key held immediately BEFORE a write replaced it: page
  -- texts, the Servicios blocks, highlights, alt texts, shop block titles
  -- (CONTENT_HISTORY_KEYS). Same idea as article_revisions, for the config
  -- table: on 2026-12-17 the panel agent replaced Shoroban's whole Servicios
  -- body with one sentence and nothing could bring it back but a backup.
  -- Written by setConfig / setConfigI18n in the same transaction as the write.
  -- lang '' is the default language (the config table); value NULL means the
  -- key had no value yet. batch groups the rows of one change (an agent
  -- proposal and its translations), so "Deshacer" undoes all of it at once.
  CREATE TABLE IF NOT EXISTS config_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT '',
    value TEXT,
    author TEXT,
    batch TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_config_revisions_key
    ON config_revisions(key, lang, id DESC);
  CREATE INDEX IF NOT EXISTS idx_config_revisions_batch
    ON config_revisions(batch);

  -- A change the panel agent proposed, shown to the customer as before/after
  -- and applied only when they press «Aplicar» (POST /api/chat/proposals/:id/apply).
  -- plan is JSON: { changes: [{key, before, after}], articles: [...] }.
  CREATE TABLE IF NOT EXISTS chat_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now')),
    resolved_at TEXT
  );

  CREATE TABLE IF NOT EXISTS chat_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT UNIQUE NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT,
    price_cents INTEGER NOT NULL DEFAULT 0,
    stock_qty INTEGER NOT NULL DEFAULT 0,
    image_url TEXT,
    feed_active INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  -- Feed-owned child rows for a product: the spec table, the gallery, and
  -- the manufacturer documents. All three are replaced wholesale on every
  -- Liderpapel sync (see src/sync/liderpapel/sync.js), so nothing here is
  -- editable and nothing here survives a SKU leaving the feed.
  CREATE TABLE IF NOT EXISTS product_features (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    value TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS product_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL,
    url TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS product_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL,
    url TEXT NOT NULL,
    label TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_product_features_sku ON product_features(sku);
  CREATE INDEX IF NOT EXISTS idx_product_images_sku ON product_images(sku);
  CREATE INDEX IF NOT EXISTS idx_product_documents_sku ON product_documents(sku);

  -- Product copy we own, as opposed to the copy Liderpapel supplies.
  --
  -- The whole point of the table is that the sync never writes to it. Once a
  -- product sheet is better than what the feed gives us, it lives here and the
  -- daily sync stops being able to overwrite it — while price, stock and the
  -- physical facts on the products row keep tracking the feed as before. That
  -- split is also what makes the content survive a change of distributor.
  --
  -- gtin/mpn are denormalized copies, not a join key: the live join is by
  -- sku, but sku is the *distributor's* identifier and would be meaningless
  -- after a provider switch. Snapshotting the barcode at authoring time is what
  -- lets a future migration re-match this copy to the same physical product.
  --
  -- source_fingerprint is the value of products.source_fingerprint at the
  -- moment this copy was written. Comparing the two is how we notice Liderpapel
  -- changed the underlying facts after we took ownership (see the drift query in
  -- site/_data/products.js). Freezing without that comparison would mean
  -- publishing a spec the manufacturer has since corrected, forever.
  CREATE TABLE IF NOT EXISTS product_content (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT UNIQUE NOT NULL,
    display_name TEXT,
    description_md TEXT,
    status TEXT NOT NULL DEFAULT 'enriched',
    tier TEXT,
    gtin TEXT,
    mpn TEXT,
    evidence TEXT,
    source_fingerprint TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_product_content_status ON product_content(status);

  CREATE TABLE IF NOT EXISTS reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    total_cents INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reservation_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reservation_id INTEGER NOT NULL,
    sku TEXT NOT NULL,
    product_name TEXT NOT NULL,
    unit_price_cents INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  -- A path this site used to serve that should now send a visitor somewhere
  -- else. 'pending' is a proposal an agent has submitted and the server has
  -- already validated (old_path 404s, new_path resolves — see
  -- src/api/redirects.js); only 'live' rows are actually served, by the
  -- middleware in src/server.js. Nothing here is ever asserted by a caller
  -- without the server re-checking it, same as product_content's identifiers.
  CREATE TABLE IF NOT EXISTS redirects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    old_path TEXT UNIQUE NOT NULL,
    new_path TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    match_tier TEXT,
    evidence TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_redirects_status ON redirects(status);

  -- One notice per key; written by BigLobster's automation through
  -- POST /api/site/notices, shown on the panel's overview until the customer
  -- dismisses it. Identical content is a no-op (a retry never brings back a
  -- dismissed notice); changed content clears dismissed_at and shows again.
  CREATE TABLE IF NOT EXISTS site_notices (
    key TEXT PRIMARY KEY,
    level TEXT NOT NULL,
    title TEXT NOT NULL,
    text TEXT NOT NULL,
    link TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    dismissed_at TEXT
  );

  -- The state of an article immediately BEFORE a write replaced it.
  --
  -- Every other content agent on this site is additive: the gap hunter writes
  -- a post that did not exist, the infographic engineer inserts a block. For
  -- those, articles.updated_at and nothing else was tolerable. The content
  -- updater rewrites prose that is already live and already correct, so a bad
  -- edit does not add noise — it destroys something. That needs an undo, and
  -- an undo needs the old bytes kept somewhere.
  --
  -- Written inside the SAME transaction as the update that supersedes it (see
  -- snapshotRevision in src/api/blog.js). Outside a transaction the pair can
  -- half-complete and the row would then describe a replacement that never
  -- happened, which is worse than no history at all.
  --
  -- author is who made the edit that replaced this snapshot, not who wrote
  -- the snapshot — so reading down the list answers "who broke this page".
  CREATE TABLE IF NOT EXISTS article_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,
    title TEXT,
    content TEXT NOT NULL,
    excerpt TEXT,
    content_hash TEXT NOT NULL,
    author TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_article_revisions_article
    ON article_revisions(article_id, id DESC);

  -- A proposed rewrite of a live article, held for a human.
  --
  -- Same contract as redirects: a proposal ALWAYS lands 'pending' however
  -- strong its evidence, and applying it is a separate explicit call. The
  -- caller never asserts its own eligibility.
  --
  -- base_hash is the articles.content_hash the agent actually read before
  -- writing this. It is the lost-update guard: shoroban already runs the
  -- infographic engineer at 02:31 and website maintenance at 02:53, both of
  -- which edit article bodies, so "the article moved under the proposal" is
  -- the normal case here and not an exotic one. A stale base_hash is refused
  -- at apply time (409) rather than silently overwriting whoever wrote last.
  --
  -- evidence is the agent's ledger — a JSON array of
  -- {claim, old, new, source_url} — so a human approving this can check the
  -- sources without re-doing the research.
  CREATE TABLE IF NOT EXISTS article_edits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,
    title TEXT,
    content TEXT,
    excerpt TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    reason TEXT,
    evidence TEXT,
    base_hash TEXT NOT NULL,
    author TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_article_edits_status
    ON article_edits(status, article_id);

  -- Business customers who see trade prices once signed in (src/api/b2b.js).
  -- Created by the admin from the panel; there is no self-registration.
  -- password_hash is scrypt ("scrypt:<salt>:<hash>", see hashPassword) — unlike
  -- the panel password these belong to third parties and are never stored in
  -- the clear.
  CREATE TABLE IF NOT EXISTS b2b_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_name TEXT NOT NULL,
    tax_id TEXT,
    contact_name TEXT,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    last_login_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  -- Trade discount per catalogue category, as a percentage off the public
  -- (VAT-included) price. Keyed by products.category verbatim — the feed's
  -- category label — because that is the only category the catalogue has. A
  -- category with no row falls back to the general discount (config key
  -- b2b_default_discount_pct); a row with 0 means "no discount here", even if
  -- the general one is higher.
  CREATE TABLE IF NOT EXISTS b2b_category_discounts (
    category TEXT PRIMARY KEY,
    discount_pct REAL NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  -- Legacy (until v1.21): retail margin per category over the purchase cost,
  -- with the general one in the liderpapel_margin_pct config key. Nothing reads
  -- either any more — the public price is made from the distributor's PVO, see
  -- category_price_adjust below. Kept, not dropped, so a downgrade finds it.
  CREATE TABLE IF NOT EXISTS category_margins (
    category TEXT PRIMARY KEY,
    margin_pct REAL NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  -- Retail price adjustment per catalogue category, as a percentage over the
  -- distributor's suggested retail price (products.pvo_ex_vat); negative
  -- undercuts it. Keyed by products.category verbatim, like
  -- b2b_category_discounts. A category with no row falls back to the general
  -- adjustment (config key liderpapel_pvo_adjust_pct, 0 = catalogue price).
  -- Ours, not the feed's: the sync reads it to price, and never writes it.
  CREATE TABLE IF NOT EXISTS category_price_adjust (
    category TEXT PRIMARY KEY,
    adjust_pct REAL NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  );
`);

// Additive migration for columns added after a client's DB was first
// created (CREATE TABLE IF NOT EXISTS above only applies to brand-new DBs).
function ensureColumn(table, column, definition) {
  const exists = db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .some((col) => col.name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

// Which model wrote each agent reply: on 2026-12-17 nobody could tell whether
// the reply that erased a page came from the paid model or a free fallback.
ensureColumn("chat_history", "model", "TEXT");
ensureColumn("articles", "cta_url", "TEXT");
ensureColumn("articles", "cta_label", "TEXT");
// Cover image URL (points at an /uploads/*.webp produced by the upload
// endpoint) and its alt text. Additive like cta_* above — the base CREATE
// TABLE stays the original schema; every later field arrives via ensureColumn.
ensureColumn("articles", "image_url", "TEXT");
ensureColumn("articles", "image_alt", "TEXT");
// Comma-separated free-text topic tags (e.g. "seo, marketing, pymes"),
// authored by the content agent per post. No fixed taxonomy — clients span
// too many sectors for one vocabulary to fit.
ensureColumn("articles", "badges", "TEXT");
ensureColumn("articles", "lang", "TEXT");            // NULL or '' = the default language
ensureColumn("articles", "translation_of", "INTEGER"); // id of the post this one translates; NULL = original
// Fingerprint of the article's own body, recomputed server-side on every
// write and never accepted from a caller — the same split as
// product_content's identifiers: the site owns the fact, the agent only
// proposes prose.
//
// It exists so a second writer can be told "this moved under you" instead of
// silently winning. `PUT /api/blog/posts/:id` is a blind COALESCE update, so
// before this column the last agent to write in a night simply erased what
// the earlier ones had done, with nothing anywhere to show it had happened.
ensureColumn("articles", "content_hash", "TEXT");
// 1 = the post is published but Google is asked not to index it (panel → Blog →
// «Ocultar a Google»). One value for a post and its translations: see
// setGoogleNoindex in src/api/blog.js.
ensureColumn("articles", "google_noindex", "INTEGER NOT NULL DEFAULT 0");
// Accent- and case-normalized "name category" used for LIKE search (see
// GET /api/products in src/api/products.js). Kept in sync by the Liderpapel
// upsert (the only writer of name/category); backfilled once below for rows
// that predate this column.
// Backfill content_hash for articles that predate the column. Without this
// every existing article starts NULL, and an agent reading one has no base
// hash to send — so the very first proposal against the existing corpus
// would have to be waved through unguarded, which is exactly the corpus that
// matters most.
const articlesNeedingHash = db
  .prepare("SELECT id, content FROM articles WHERE content_hash IS NULL")
  .all();
if (articlesNeedingHash.length > 0) {
  const backfillHash = db.prepare("UPDATE articles SET content_hash = ? WHERE id = ?");
  const backfill = db.transaction((rows) => {
    for (const row of rows) backfillHash.run(hashContent(row.content), row.id);
  });
  backfill(articlesNeedingHash);
}

ensureColumn("products", "search_text", "TEXT NOT NULL DEFAULT ''");
// Product identifiers and physical facts, all straight from the feed's
// Catalog file. gtin is the EAN of the sellable unit and mpn the
// manufacturer's own reference — together they identify the exact article,
// which is what makes it safe to match this product against an external
// source. brand/weight/dimensions are shown on the product page and in its
// schema.org markup. Feed-owned: never edit these by hand, the next sync
// wins.
// Hash of the feed-supplied facts a product sheet is written from — title,
// description, specs, identifiers, documents. Refreshed on every sync. On its
// own it means nothing; its job is to be compared against the copy stored in
// product_content when we took ownership, which is how a frozen sheet notices
// the distributor corrected something underneath it.
ensureColumn("products", "source_fingerprint", "TEXT");
// Why a sheet was passed over, when status is 'skipped'. Some products carry
// nothing to write from — the feed knows a brand and nothing else — and an
// agent that correctly declines to invent specifications has to be able to
// record that. Without it the same unwritable product leads the queue every
// day forever and the batch silently shrinks. The skip lapses on its own when
// source_fingerprint moves, i.e. exactly when the distributor supplies
// something new to write from.
ensureColumn("product_content", "skip_reason", "TEXT");
// Accent- and case-normalized copy of the title we wrote, so a rewritten sheet
// can be found by the words it actually shows. It cannot live in
// products.search_text: that column is rebuilt from the feed on every sync and
// would lose this by morning. Backfilled below for rows written before it
// existed.
ensureColumn("product_content", "search_text", "TEXT NOT NULL DEFAULT ''");

const contentNeedingSearchText = db
  .prepare("SELECT sku, display_name FROM product_content WHERE search_text = '' AND display_name IS NOT NULL")
  .all();
if (contentNeedingSearchText.length > 0) {
  const backfillContentSearch = db.prepare(
    "UPDATE product_content SET search_text = ? WHERE sku = ?",
  );
  const backfill = db.transaction((rows) => {
    for (const row of rows) {
      backfillContentSearch.run(normalizeForSearch(row.display_name), row.sku);
    }
  });
  backfill(contentNeedingSearchText);
}
// Which B2B account placed a reservation, if any. company is a snapshot, not a
// join: the account can be renamed or deleted later and the order must still
// say who it was priced for.
ensureColumn("reservations", "b2b_account_id", "INTEGER");
ensureColumn("reservations", "b2b_company", "TEXT");
// Whether total_cents / unit_price_cents include VAT. Public reservations do
// (1); B2B ones are priced without it (0) and carry the VAT separately in
// vat_cents. A flag rather than "b2b_account_id is set" because B2B
// reservations placed before trade prices went ex-VAT did include it — the
// default of 1 keeps every existing row reading correctly.
ensureColumn("reservations", "vat_included", "INTEGER NOT NULL DEFAULT 1");
ensureColumn("reservations", "vat_cents", "INTEGER");
// When the buyer ticked "acepto las condiciones de venta" (src/api/reservations.js).
// NULL on orders placed before the checkbox existed.
ensureColumn("reservations", "terms_accepted_at", "TEXT");
// Delivery zone chosen at checkout (label snapshot) and its price, VAT included
// for retail / net for B2B like total_cents, which already contains it.
ensureColumn("reservations", "shipping_zone", "TEXT");
ensureColumn("reservations", "shipping_cents", "INTEGER");
// Delivery address typed at checkout, one formatted line (src/shipping.js).
ensureColumn("reservations", "shipping_address", "TEXT");
// Card payment through MONEI (src/api/monei.js): the id of the payment created
// for this order, and when MONEI's callback confirmed it was paid. paid_at is
// also what makes the callback idempotent (it only applies while it is NULL).
ensureColumn("reservations", "monei_payment_id", "TEXT");
ensureColumn("reservations", "paid_at", "TEXT");
// One-time "choose your password" link for a B2B account (src/api/b2b.js).
// Only the token's SHA-256 is kept, so a copy of the database cannot be used
// to set anyone's password. An account created this way has an empty
// password_hash (the column is NOT NULL) until the link is used.
ensureColumn("b2b_accounts", "password_token_hash", "TEXT");
ensureColumn("b2b_accounts", "password_token_expires_at", "TEXT");
ensureColumn("products", "gtin", "TEXT");
ensureColumn("products", "mpn", "TEXT");
ensureColumn("products", "brand", "TEXT");
ensureColumn("products", "weight_grams", "REAL");
ensureColumn("products", "dimensions_mm", "TEXT");
// The feed's ex-VAT purchase price, in euros as the feed gives it (not rounded
// to cents: price_cents is derived from it, and rounding twice would move a
// re-priced product off the price the sync gives it). Feed-owned. NULL on rows
// synced before the column existed, until the next sync fills it — those keep
// their price when a margin changes (src/api/pricing.js).
ensureColumn("products", "cost_ex_vat", "REAL");
// The distributor's suggested retail price for its general catalogue, ex VAT —
// the PVO the public price is made from (src/sync/liderpapel/mapping.js) — and
// the product's own VAT rate as a fraction (0.21, 0.10, 0.04). Both feed-owned,
// in the feed's own precision like cost_ex_vat. NULL / 0.21 on rows synced
// before the columns existed, until the next sync fills them.
ensureColumn("products", "pvo_ex_vat", "REAL");
ensureColumn("products", "vat_rate", "REAL NOT NULL DEFAULT 0.21");

const productsNeedingSearchText = db
  .prepare("SELECT id, name, category FROM products WHERE search_text = ''")
  .all();
if (productsNeedingSearchText.length > 0) {
  const backfillSearchText = db.prepare(
    "UPDATE products SET search_text = ? WHERE id = ?",
  );
  const backfill = db.transaction((rows) => {
    for (const row of rows) {
      backfillSearchText.run(
        normalizeForSearch(`${row.name} ${row.category || ""}`),
        row.id,
      );
    }
  });
  backfill(productsNeedingSearchText);
}

// Seeds a config default without triggering scheduleRebuild() (unlike
// setConfig) and without overwriting a value an admin already set.
//
// Reads before it writes. INSERT OR IGNORE takes the write lock even when it
// ignores, and this runs on import — so the build child (src/build/rebuild.js)
// opening a settled database used to queue behind the catalogue sync's
// transaction and fail with SQLITE_BUSY after better-sqlite3's 5s timeout.
// On a settled database the SELECT is all that runs, and a SELECT never waits
// for a writer in WAL mode.
const hasConfig = db.prepare("SELECT 1 FROM config WHERE key = ?");
function seedConfigDefault(key, value) {
  if (hasConfig.get(key)) return;
  db.prepare("INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)").run(key, value);
}

// v1.39.0 renamed the chat widget's keys to the names of the Site Launch
// contract (src/chat-widget.js). An old value is copied once; the old row is
// kept, so a rollback to an older release still finds its widget. Same
// read-first rule as seedConfigDefault: a settled database only SELECTs.
for (const [from, to] of [
  ["chat_widget_url", "chat_widget_base_url"],
  ["chat_widget_token", "chat_widget_website_token"],
]) {
  if (hasConfig.get(to)) continue;
  const old = db.prepare("SELECT value FROM config WHERE key = ?").get(from);
  if (old) db.prepare("INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)").run(to, old.value);
}

seedConfigDefault("liderpapel_sftp_host", "sftp.liderpapel.com");
seedConfigDefault("liderpapel_sftp_port", "22");
// No account-specific default: sftp_user and supplier_code identify one
// customer's Liderpapel account and must be set per deployment in the panel
// (Productos → Sincronización), not baked into the shared package.
seedConfigDefault("liderpapel_sftp_user", "");
seedConfigDefault("liderpapel_supplier_code", "");
// Markup applied to the feed's ex-VAT purchase price (see
// src/sync/liderpapel/parse.js); a whole-number percentage, e.g. "40" = 40%.
seedConfigDefault("liderpapel_margin_pct", "40");
seedConfigDefault("whatsapp_bot_enabled", "0");
// B2B area ships off: most clients have no trade customers, and on those the
// /profesionales page and its links should simply not exist.
seedConfigDefault("b2b_enabled", "0");
seedConfigDefault("b2b_default_discount_pct", "0");

// Shop landing blocks — seeded so a fresh deployment has a presentable
// catalogue front page before anyone opens the panel. Titles are Spanish
// because customer-facing copy is (see CLAUDE.md); the panel can change them.
//
// "marcas" ships off: it is the one block that needs a real brand-rich feed to
// look like anything, and it adds a /productos/marca/{slug}/ page per brand.
// "vendidos" ships on even though it renders nothing until there are confirmed
// orders — it hides itself, then appears on its own once the shop has sales.
//
// The item counts differ per block because the layouts do (see `layout` in
// src/content/shop-blocks.js): showcase blocks draw large cards and want one or
// two rows, the strip scrolls so it can hold more.
seedConfigDefault("shop_blocks_order", "vendidos\ndestacados\nnovedades\ncategorias\nmarcas");
seedConfigDefault("shop_vendidos_enabled", "1");
seedConfigDefault("shop_vendidos_title", "Lo más vendido");
seedConfigDefault("shop_vendidos_limit", "3");
seedConfigDefault("shop_destacados_enabled", "1");
seedConfigDefault("shop_destacados_title", "Destacados");
seedConfigDefault("shop_destacados_limit", "6");
seedConfigDefault("shop_destacados_mode", "auto");
seedConfigDefault("shop_destacados_items", "");
seedConfigDefault("shop_novedades_enabled", "1");
seedConfigDefault("shop_novedades_title", "Novedades");
seedConfigDefault("shop_novedades_limit", "10");
seedConfigDefault("shop_categorias_enabled", "1");
seedConfigDefault("shop_categorias_title", "Explora por categoría");
seedConfigDefault("shop_categorias_limit", "6");
seedConfigDefault("shop_categorias_mode", "auto");
seedConfigDefault("shop_categorias_items", "");
seedConfigDefault("shop_marcas_enabled", "0");
seedConfigDefault("shop_marcas_title", "Marcas");
seedConfigDefault("shop_marcas_limit", "12");
seedConfigDefault("shop_marcas_mode", "auto");
seedConfigDefault("shop_marcas_items", "");

export function getConfig(key) {
  const row = db.prepare("SELECT value FROM config WHERE key = ?").get(key);
  return row ? row.value : null;
}

// Revisions kept per key and language. A page body is a few KB; 30 versions
// of each content key is well under a megabyte on any site.
export const CONFIG_REVISIONS_PER_KEY = 30;

const insertConfigRevision = db.prepare(
  "INSERT INTO config_revisions (key, lang, value, author, batch) VALUES (?, ?, ?, ?, ?)",
);
const pruneConfigRevisions = db.prepare(
  `DELETE FROM config_revisions
    WHERE key = ? AND lang = ?
      AND id NOT IN (
        SELECT id FROM config_revisions WHERE key = ? AND lang = ?
        ORDER BY id DESC LIMIT ${CONFIG_REVISIONS_PER_KEY}
      )`,
);

// Snapshot the value being replaced, unless nothing changes. Returns the
// revision id, or null when no row was written.
function snapshotConfig(key, lang, previous, next, { author, batch } = {}) {
  if (!isContentHistoryKey(key)) return null;
  if ((previous ?? "") === (next ?? "")) return null;
  const { lastInsertRowid } = insertConfigRevision.run(
    key,
    lang,
    previous,
    author ? String(author).slice(0, 60) : null,
    batch ? String(batch).slice(0, 60) : null,
  );
  pruneConfigRevisions.run(key, lang, key, lang);
  return Number(lastInsertRowid);
}

const writeConfig = db.transaction((key, value, opts) => {
  const previous = getConfig(key);
  const revisionId = snapshotConfig(key, "", previous, value, opts);
  db.prepare(
    "INSERT OR REPLACE INTO config (key, value, updated_at) VALUES (?, ?, datetime('now'))",
  ).run(key, value);
  return revisionId;
});

// opts.author: who made this write ("panel", "agente", "hermes:…", "revert"),
// shown in the panel's history. opts.batch groups several writes into one
// change that can be undone together. opts.rebuild === false skips the
// rebuild, for a key no built page reads (service_plan). Returns the revision
// id or null.
export function setConfig(key, value, opts = {}) {
  const revisionId = writeConfig(key, value, opts);
  if (opts.rebuild !== false) scheduleRebuild();
  return revisionId;
}

export const TRANSLATABLE_CONFIG_KEYS = [
  "sector",
  "biz_hours",
  "servicios_blocks",
  "page_index_title",
  "page_index_subtitle",
  "page_index_desc",
  "page_index_body",
  "page_index_highlights",
  "page_index_image_alt",
  "page_quienes_title",
  "page_quienes_subtitle",
  "page_quienes_desc",
  "page_quienes_image_alt",
  "page_servicios_title",
  "page_servicios_subtitle",
  "page_servicios_desc",
  "page_servicios_image_alt",
  "page_contacto_title",
  "page_contacto_subtitle",
  "page_contacto_desc",
  "page_contacto_image_alt",
  "page_blog_title",
  "page_blog_subtitle",
];

export function getConfigI18n(key, lang) {
  const row = db
    .prepare("SELECT value FROM config_i18n WHERE key = ? AND lang = ?")
    .get(key, lang);
  return row ? row.value : null;
}

const writeConfigI18n = db.transaction((key, lang, value, opts) => {
  const revisionId = snapshotConfig(key, lang, getConfigI18n(key, lang), value, opts);
  db.prepare(
    "INSERT OR REPLACE INTO config_i18n (key, lang, value, updated_at) VALUES (?, ?, ?, datetime('now'))",
  ).run(key, lang, value);
  return revisionId;
});

export function setConfigI18n(key, lang, value, opts = {}) {
  const revisionId = writeConfigI18n(key, lang, value, opts);
  scheduleRebuild();
  return revisionId;
}

// Keys whose every write is versioned: everything a visitor reads as the
// site's content. Settings, secrets and legal data are not (legal data is
// edited by hand in its own form, and a secret must not linger in a history).
export const CONTENT_HISTORY_KEYS = new Set([
  ...TRANSLATABLE_CONFIG_KEYS,
  "shop_vendidos_title",
  "shop_destacados_title",
  "shop_novedades_title",
  "shop_categorias_title",
  "shop_marcas_title",
]);

export function isContentHistoryKey(key) {
  return CONTENT_HISTORY_KEYS.has(key);
}

export default db;
