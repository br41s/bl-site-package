import express from "express";
import multer from "multer";
import { createReadStream, readFileSync } from "node:fs";
import { writeFile, rename, unlink } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import db, {
  getConfig,
  setConfig,
  getConfigI18n,
  setConfigI18n,
  PUBLIC_CONFIG_KEYS,
  TRANSLATABLE_CONFIG_KEYS,
  DB_PATH,
  isContentHistoryKey,
} from "../db/database.js";
import { requireAuth, verifyRequestToken } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { optimizeToWebp } from "../media/optimize-image.js";
import { UPLOADS_DIR as uploadsDir } from "../media/uploads-dir.js";
import { getBuildState, scheduleRebuild } from "../build/rebuild.js";
import { SHOP_BLOCK_KEYS, SHOP_BLOCK_VALIDATORS } from "../content/shop-blocks.js";
import { formatContent } from "../content/format-content.js";
import { translateFields, TRANSLATABLE_TEXT_KEYS } from "../content/translate.js";
import { getAgentApiKey, getAgentModel } from "../ai/agent-config.js";
import {
  fromHeader,
  getMailSettings,
  isSmtpConfigured,
  isNotifyEmailConfigured,
  sendMail,
  getLastContactEmail,
  getLastVisitorEmail,
} from "../mail/mailer.js";
import { isTurnstileConfigured } from "../turnstile.js";
import { CHAT_WIDGET_KEYS, CHAT_WIDGET_VALIDATORS, CHAT_WIDGET_ERRORS } from "../chat-widget.js";
import { KNOWLEDGE_TOKEN_KEY, KNOWLEDGE_TOKEN_ERROR, isValidKnowledgeToken } from "../knowledge-token.js";
import { BUSINESS_RULES_KEYS, BUSINESS_RULES_VALIDATORS, BUSINESS_RULES_ERRORS } from "../business-rules.js";
import { isValidBic, isValidIban } from "../utils/iban.js";
import { isValidShippingZones } from "../shipping.js";
import { isValidServiciosBlocks } from "../content/servicios-blocks.js";
import { SERVICE_PLAN_KEY, SERVICE_PLAN_ERROR, isValidServicePlan } from "../service-plan.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { resolveLanguages, SUPPORTED_LANGUAGES } from "../i18n/languages.js";
import { LAYOUTS } from "../content/layouts.js";
import { backupFilename, createSiteBackup } from "../backup/site-backup.js";
import { contentLabel } from "../content/content-labels.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// The deployed release, so a monitoring caller can tell an instance running an
// old build from an up-to-date one. package.json is the only version this repo
// has — there is no git checkout in the container (the Dockerfile COPYs the
// tree) — so bumping it in a release is what makes this field move.
const APP_VERSION = JSON.parse(
  readFileSync(join(__dirname, "../../package.json"), "utf8"),
).version;

// Accepted logo formats. SVG is intentionally excluded: an SVG with an inline
// <script> served from /uploads (same-origin, and the CSP allows
// script-src 'unsafe-inline') is a stored-XSS vector. Only raster formats are
// allowed. The extension is taken from this validated-mimetype map, never from
// the client-controlled originalname.
const LOGO_MIME_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

// Memory, not disk: the file is only written once multer has accepted the whole
// upload. The logo used to go straight to data/uploads/logo.<ext> through
// diskStorage, and when an upload was rejected mid-stream (over the size limit)
// multer deleted the partial file — which was the customer's live logo, at the
// same fixed path. logo_ext still pointed at it, so the public site showed a
// broken image. 2 MiB in memory for one authenticated route is nothing.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (LOGO_MIME_EXT[file.mimetype]) cb(null, true);
    else cb(new Error("Solo se permiten imágenes PNG, JPG o WebP"));
  },
});

// Multer's own messages are English ("File too large") and reach the
// customer's panel verbatim.
const MULTER_ERRORS_ES = {
  LIMIT_FILE_SIZE: "El logo no puede superar los 2 MB",
  LIMIT_UNEXPECTED_FILE: "Campo de archivo inesperado",
};

// Write-then-rename: a failed write (disk full) leaves the old logo intact, and
// a visitor never gets a half-written file. The temp name is a dotfile in the
// same directory, so the rename is atomic, express.static never serves it, and
// the uploads sweeper (hash-named *.webp only) never sees it.
//
// A logo of a different format (logo.png -> logo.jpg) leaves the old file on
// disk on purpose. Pages already built still point at it until the background
// rebuild swaps _site, and two concurrent uploads can finish in either order,
// so deleting "the other" variant could leave logo_ext naming a file that is
// gone. At most two stale files of 2 MiB each, one per other format.
async function writeLogo(buffer, ext) {
  const tmp = join(uploadsDir, `.logo-${randomBytes(8).toString("hex")}.tmp`);
  try {
    await writeFile(tmp, buffer);
    await rename(tmp, join(uploadsDir, "logo." + ext));
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}


const router = express.Router();

// Translation spends the client's OpenRouter credit, one call per language,
// so it is capped like the chat agent's endpoint. Shared with the blog
// translation route, which imports it.
export const translateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: "Demasiadas traducciones seguidas, espera un momento.",
});

// Current language configuration. The plain config keys hold the default
// language; per-language translations live in config_i18n (see database.js).
export function currentLanguages() {
  return resolveLanguages({
    siteLanguages: getConfig("site_languages"),
    defaultLanguage: getConfig("default_language"),
  });
}

// Translate the default-language page texts into every other enabled
// language, one OpenRouter call per language. Only prose keys are eligible;
// site_url, the sector chip, the hours line and the Servicios blocks are not
// page prose and are reported as skipped.
// opts.batch / opts.author tag the translation writes in the content history,
// so undoing an agent's change also undoes the translations made from it.
export async function translateConfigTexts(keys, opts = {}) {
  const { default: def, codes } = currentLanguages();
  const targets = codes.filter((code) => code !== def);
  if (!targets.length) {
    return { ok: true, translated: [], failed: [], skipped: [] };
  }

  const skipped = [];
  const fields = {};
  const seen = new Set();
  for (const raw of Array.isArray(keys) ? keys : []) {
    const key = typeof raw === "string" ? raw : String(raw);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!TRANSLATABLE_TEXT_KEYS.includes(key)) {
      skipped.push({ key, reason: "not_translatable" });
      continue;
    }
    const value = getConfig(key);
    if (value === null || value === undefined || String(value).trim() === "") {
      skipped.push({ key, reason: "empty" });
      continue;
    }
    fields[key] = String(value);
  }

  const fieldKeys = Object.keys(fields);
  if (!fieldKeys.length) {
    return { ok: true, translated: [], failed: [], skipped };
  }

  const apiKey = getAgentApiKey();
  if (!apiKey) return { ok: false, code: "no_api_key" };
  const model = getAgentModel();

  const results = await Promise.all(
    targets.map(async (lang) => ({
      lang,
      result: await translateFields({ fields, from: def, to: lang, apiKey, model }),
    })),
  );

  const translated = [];
  const failed = [];
  for (const { lang, result } of results) {
    if (!result.ok) {
      failed.push({ lang, error: result.error, ...(result.detail ? { detail: result.detail } : {}) });
      continue;
    }
    // Overwriting an older translation is intended: the default text it was
    // made from just changed.
    for (const key of fieldKeys) {
      setConfigI18n(key, lang, result.fields[key], {
        author: opts.author || "translation",
        batch: opts.batch,
      });
    }
    translated.push({ lang, keys: fieldKeys });
  }

  if (translated.length) scheduleRebuild();
  return { ok: true, translated, failed, skipped };
}

// GET /api/site/config — public
router.get("/config", (req, res) => {
  const { default: def, codes } = currentLanguages();
  const rawLang = req.query.lang;
  const lang = typeof rawLang === "string" ? rawLang.trim().toLowerCase() : "";
  if (lang && !codes.includes(lang)) {
    return res.status(400).json({ error: "Idioma no válido" });
  }
  const config = {};
  for (const k of PUBLIC_CONFIG_KEYS) config[k] = getConfig(k);
  // The chat widget's keys are for the panel's own form (src/chat-widget.js):
  // the stored values, not the env override, and only with a panel session.
  if (verifyRequestToken(req)) {
    for (const k of CHAT_WIDGET_KEYS) config[k] = getConfig(k) || "";
    for (const k of BUSINESS_RULES_KEYS) config[k] = getConfig(k) || "";
    config[SERVICE_PLAN_KEY] = getConfig(SERVICE_PLAN_KEY) || "";
  }
  if (lang && lang !== def) {
    // Non-default language: expose translated values for translatable keys.
    // No fallback to the default — an empty string means "not translated yet".
    for (const k of TRANSLATABLE_CONFIG_KEYS) {
      config[k] = getConfigI18n(k, lang) ?? "";
    }
    config.lang = lang;
    // What a translation may carry: the panel sends only these with `lang`.
    config.translatable_keys = TRANSLATABLE_CONFIG_KEYS;
  }
  res.json(config);
});

// POST /api/site/texts — save page texts
router.post("/texts", requireAuth, (req, res) => {
  const allowed = [
    "site_url",
    "google_site_verification",
    "page_index_title",
    "page_index_subtitle",
    "page_index_desc",
    "page_index_body",
    "page_quienes_title",
    "page_quienes_subtitle",
    "page_quienes_desc",
    "page_servicios_title",
    "page_servicios_subtitle",
    "page_servicios_desc",
    "page_contacto_title",
    "page_contacto_subtitle",
    "page_contacto_desc",
    "page_blog_title",
    "page_blog_subtitle",
    "smtp_host",
    "smtp_port",
    "smtp_user",
    "smtp_pass",
    "notify_email",
    "ai_model",
    "image_model",
    "page_index_image",
    "page_index_image_alt",
    "page_quienes_image",
    "page_quienes_image_alt",
    "page_servicios_image",
    "page_servicios_image_alt",
    "page_contacto_image",
    "page_contacto_image_alt",
    "whatsapp_number",
    "legal_name",
    "legal_id",
    "legal_address",
    "legal_email",
    "legal_registry",
    "sales_shipping_text",
    "shipping_zones",
    "servicios_blocks",
    "legal_adr",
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
    "accent_color",
    "radius_style",
    "theme_default",
    "hero_density",
    "hero_game",
    "site_style",
    "page_index_highlights",
    "turnstile_site_key",
    "turnstile_secret_key",
    "whatsapp_bot_enabled",
    ...CHAT_WIDGET_KEYS,
    KNOWLEDGE_TOKEN_KEY,
    ...BUSINESS_RULES_KEYS,
    SERVICE_PLAN_KEY,
    "bank_holder",
    "bank_iban",
    "bank_bic",
    "site_languages",
    ...SHOP_BLOCK_KEYS,
  ];
  // Appearance fields are picked from a fixed <select> in the panel, but they
  // still land in this endpoint as free text — and accent_color in particular
  // is interpolated into an unescaped <style> block at render time (see
  // base.njk), so a bad value there is a CSS/markup injection vector, not just
  // a cosmetic bug. Reject anything outside the accepted shape instead of
  // storing it.
  const APPEARANCE_VALIDATORS = {
    accent_color: (v) => v === "" || /^#[0-9a-fA-F]{6}$/.test(v),
    radius_style: (v) => ["", "sharp", "default", "rounded"].includes(v),
    theme_default: (v) => ["", "light", "dark"].includes(v),
    hero_density: (v) => ["", "compact", "spacious"].includes(v),
    hero_game: (v) => ["", "1"].includes(v),
    // "" or a key of LAYOUTS (the customer picks a layout; unknown names are rejected).
    site_style: (v) => v === "" || Object.prototype.hasOwnProperty.call(LAYOUTS, v),
    // Goes into a meta attribute in every page's <head>; Google's tokens are
    // base64url, so anything else is a paste error or an injection attempt.
    google_site_verification: (v) => /^[A-Za-z0-9_-]{0,100}$/.test(v),
    bank_iban: (v) => v === "" || isValidIban(v),
    bank_bic: (v) => v === "" || isValidBic(v),
    shipping_zones: isValidShippingZones,
    servicios_blocks: isValidServiciosBlocks,
    whatsapp_bot_enabled: (v) => ["", "0", "1"].includes(v),
    // Interpolated into every page and the CSP header (src/chat-widget.js).
    ...CHAT_WIDGET_VALIDATORS,
    [KNOWLEDGE_TOKEN_KEY]: isValidKnowledgeToken,
    ...BUSINESS_RULES_VALIDATORS,
    ...SHOP_BLOCK_VALIDATORS,
    [SERVICE_PLAN_KEY]: isValidServicePlan,
  };

  const { default: def, codes } = currentLanguages();
  const rawLang = req.body.lang;
  const lang = typeof rawLang === "string" ? rawLang.trim().toLowerCase() : "";
  const hasLang = rawLang !== undefined && rawLang !== null;
  if (hasLang && lang !== def && !codes.includes(lang)) {
    return res.status(400).json({ error: "Idioma no válido" });
  }
  const isTranslation = hasLang && lang !== "" && lang !== def;

  // Every value is checked before any is written: a rejected field must not
  // leave another sent alongside it saved on its own.
  // A translation may also carry translatable keys the default language edits
  // elsewhere (sector is set by /setup), or its chip could never be translated.
  const writable = isTranslation ? [...new Set([...allowed, ...TRANSLATABLE_CONFIG_KEYS])] : allowed;
  const keys = writable.filter((key) => req.body[key] !== undefined);

  if (isTranslation) {
    // A translation may only carry translatable keys. This also blocks
    // site_languages (and any other non-translatable field) from being written
    // as if it were per-language content.
    for (const key of keys) {
      if (!TRANSLATABLE_CONFIG_KEYS.includes(key)) {
        return res.status(400).json({ error: `Campo no traducible: ${key}` });
      }
    }
  }

  for (const key of keys) {
    const validator = APPEARANCE_VALIDATORS[key];
    if (validator && !validator(req.body[key])) {
      return res.status(400).json({ error: CHAT_WIDGET_ERRORS[key] || BUSINESS_RULES_ERRORS[key] || (key === SERVICE_PLAN_KEY && SERVICE_PLAN_ERROR) || (key === KNOWLEDGE_TOKEN_KEY && KNOWLEDGE_TOKEN_ERROR) || `Valor no válido para ${key}` });
    }
  }

  // site_languages: comma-separated supported codes, no duplicates, non-empty,
  // and it must contain the current default language. Stored normalised.
  if (keys.includes("site_languages")) {
    const raw = String(req.body.site_languages);
    const parts = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    const valid =
      parts.length > 0 &&
      parts.every((code) => Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, code)) &&
      new Set(parts).size === parts.length &&
      parts.includes(def);
    if (!valid) {
      return res.status(400).json({ error: "Valor no válido para site_languages" });
    }
    req.body.site_languages = parts.join(",");
  }

  // Who wrote it, for the content history. The panel sends nothing ("panel");
  // an agent writing with the panel token (Hermes) may name itself.
  const author = historyAuthor(req.body.author);
  if (isTranslation) {
    for (const key of keys) setConfigI18n(key, lang, req.body[key], { author });
  } else {
    // Neither is read by any page: no rebuild for them.
    const unbuilt = [SERVICE_PLAN_KEY, KNOWLEDGE_TOKEN_KEY];
    for (const key of keys) setConfig(key, req.body[key], { author, rebuild: !unbuilt.includes(key) });
  }
  res.json({ success: true });
});

function historyAuthor(raw) {
  if (typeof raw !== "string") return "panel";
  const clean = raw.replace(/[^\p{L}\p{N} _.:-]/gu, "").trim().slice(0, 40);
  return clean || "panel";
}

// ── Content history (config_revisions) ──────────────────────────────
//
// Every write to a content key keeps the value it replaced (setConfig in
// database.js). These routes list it and put an old value back; putting it
// back is itself a write, so a restore can be undone the same way.

function revisionPreview(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > 160 ? text.slice(0, 160) + "…" : text;
}

function currentValue(key, lang) {
  return lang ? getConfigI18n(key, lang) : getConfig(key);
}

// GET /api/site/texts/history?key=&lang= — newest first, at most 100.
router.get("/texts/history", requireAuth, (req, res) => {
  const where = [];
  const args = [];
  if (typeof req.query.key === "string" && req.query.key) {
    where.push("key = ?");
    args.push(req.query.key);
  }
  if (typeof req.query.lang === "string") {
    where.push("lang = ?");
    args.push(req.query.lang);
  }
  const rows = db
    .prepare(
      `SELECT id, key, lang, value, author, batch, created_at FROM config_revisions
        ${where.length ? "WHERE " + where.join(" AND ") : ""}
        ORDER BY id DESC LIMIT 100`,
    )
    .all(...args);
  res.json({
    revisions: rows.map(({ value, ...row }) => ({
      ...row,
      label: contentLabel(row.key, row.lang),
      preview: revisionPreview(value),
      length: value === null ? 0 : value.length,
    })),
  });
});

// GET /api/site/texts/revisions/:id — one revision with its full value, and
// the value the key holds now, so the panel can show what a restore changes.
router.get("/texts/revisions/:id", requireAuth, (req, res) => {
  const rev = db.prepare("SELECT * FROM config_revisions WHERE id = ?").get(req.params.id);
  if (!rev) return res.status(404).json({ error: "Versión no encontrada" });
  res.json({ ...rev, label: contentLabel(rev.key, rev.lang), current: currentValue(rev.key, rev.lang) });
});

// Undo a whole batch: every key it touched goes back to the value it had
// before the batch, but only if nothing wrote that key afterwards, or the
// undo would silently erase a later edit. Checked for every key before any
// is written.
export function revertBatch(batch, author = "revert") {
  const rows = db
    .prepare("SELECT * FROM config_revisions WHERE batch = ? ORDER BY id ASC")
    .all(batch);
  if (!rows.length) return { ok: false, status: 404, error: "No hay cambios que deshacer" };
  const first = new Map();
  for (const row of rows) {
    const id = `${row.key}\u0000${row.lang}`;
    if (!first.has(id)) first.set(id, row);
  }
  const lastId = rows[rows.length - 1].id;
  const later = db.prepare(
    "SELECT 1 FROM config_revisions WHERE key = ? AND lang = ? AND id > ? AND (batch IS NULL OR batch != ?) LIMIT 1",
  );
  for (const row of first.values()) {
    if (later.get(row.key, row.lang, lastId, batch)) {
      return {
        ok: false,
        status: 409,
        error:
          "Ese texto se ha vuelto a cambiar después, así que no lo deshago para no perder el cambio posterior. Puedes restaurar una versión concreta desde Mi sitio → Páginas → Historial de cambios.",
      };
    }
  }
  const undoBatch = `undo-${batch}`.slice(0, 60);
  const keys = [];
  db.transaction(() => {
    for (const row of first.values()) {
      const value = row.value ?? "";
      if (row.lang) setConfigI18n(row.key, row.lang, value, { author, batch: undoBatch });
      else setConfig(row.key, value, { author, batch: undoBatch });
      keys.push(row.lang ? `${row.key} (${row.lang})` : row.key);
    }
  })();
  return { ok: true, keys };
}

// POST /api/site/texts/revert — { revision_id } restores one version;
// { batch } undoes a whole change (an agent proposal and its translations).
router.post("/texts/revert", requireAuth, (req, res) => {
  const { revision_id, batch } = req.body || {};
  if (typeof batch === "string" && batch) {
    const result = revertBatch(batch);
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    return res.json({ success: true, keys: result.keys });
  }
  const rev = db.prepare("SELECT * FROM config_revisions WHERE id = ?").get(revision_id);
  if (!rev) return res.status(404).json({ error: "Versión no encontrada" });
  if (!isContentHistoryKey(rev.key)) return res.status(400).json({ error: "Campo no restaurable" });
  const value = rev.value ?? "";
  if (rev.lang) setConfigI18n(rev.key, rev.lang, value, { author: "revert" });
  else setConfig(rev.key, value, { author: "revert" });
  res.json({ success: true, key: rev.key, lang: rev.lang });
});

// POST /api/site/texts/translate — translate the default-language page texts
// into every other enabled language (one OpenRouter call per language).
router.post(
  "/texts/translate",
  requireAuth,
  translateLimiter,
  asyncHandler(async (req, res) => {
    const { keys } = req.body || {};
    if (
      !Array.isArray(keys) ||
      keys.length < 1 ||
      keys.length > 30 ||
      !keys.every((key) => typeof key === "string")
    ) {
      return res.status(400).json({ error: "keys debe ser una lista de claves" });
    }

    const result = await translateConfigTexts(keys);
    if (!result.ok) {
      return res.status(400).json({ error: "no_api_key" });
    }

    res.json({
      success: true,
      translated: result.translated,
      failed: result.failed,
      skipped: result.skipped,
    });
  }),
);

// POST /api/site/logo — upload logo. The multer error callback turns a
// rejected upload (wrong type, too large) into a clean 400 instead of the
// default 500 HTML error page.
router.post("/logo", requireAuth, (req, res, next) => {
  // multer calls this back itself, outside Express's reach, so asyncHandler
  // cannot wrap it: a rejection here has to be passed on by hand.
  upload.single("logo")(req, res, (err) => handleLogoUpload(err, req, res).catch(next));
});

async function handleLogoUpload(err, req, res) {
  if (err)
    return res.status(400).json({
      error:
        (err instanceof multer.MulterError && MULTER_ERRORS_ES[err.code]) ||
        err.message ||
        "No se pudo subir el archivo",
    });
  if (!req.file)
    return res.status(400).json({ error: "No se recibió ningún archivo" });
  const ext = LOGO_MIME_EXT[req.file.mimetype];
  try {
    await writeLogo(req.file.buffer, ext);
  } catch (writeErr) {
    console.error("logo: no se pudo guardar:", writeErr.message);
    return res.status(500).json({ error: "No se pudo guardar el logo" });
  }
  // Only after the file is in place, so logo_ext never names a missing file.
  setConfig("logo_ext", ext);
  res.json({ success: true, path: "/uploads/logo." + ext });
}

// POST /api/site/upload-image — store a generated/uploaded image.
// Body: { image_base64 } (bare base64 or a data: URI). The bytes are decoded,
// validated as a safe raster format, downscaled and re-encoded to WebP (see
// optimizeToWebp — re-encoding is the security boundary), then written under
// data/uploads with a content-hash filename so identical images dedupe and the
// name is never client-controlled. Returns the public /uploads URL. The large
// base64 body is parsed by a route-scoped express.json limit (see server.js).
router.post("/upload-image", requireAuth, asyncHandler(async (req, res) => {
  try {
    const { buffer, filename } = await optimizeToWebp(req.body?.image_base64);
    await writeFile(join(uploadsDir, filename), buffer);
    res.json({ success: true, url: "/uploads/" + filename });
  } catch (err) {
    res.status(400).json({ error: err.message || "No se pudo procesar la imagen" });
  }
}));

// GET /api/site/status — operational health for the maintenance agent.
//
// Authenticated: this is the panel's own view of the instance, not something a
// visitor needs. It answers three questions that are otherwise unanswerable
// from outside a client's deploy: is this instance on the current release, did
// the last background rebuild succeed, and can the instance send mail at all.
//
// Presence booleans only, never values. The SMTP host, user, password and the
// notification address are all in the same config table as the panel password
// and the client's OpenRouter key; this endpoint reports whether they are set
// and nothing more.
router.get("/status", requireAuth, (req, res) => {
  const settings = getMailSettings();
  const build = getBuildState();

  const counts = Object.fromEntries(
    db
      .prepare("SELECT status, COUNT(*) AS n FROM articles GROUP BY status")
      .all()
      .map((row) => [row.status, row.n]),
  );

  res.json({
    version: APP_VERSION,
    // Tells the maintenance agent this instance supports the test mode
    // (test:true on the contact form and the checkout).
    test_mode: true,
    built_at: build.at,
    last_build_ok: build.ok,
    smtp_configured: isSmtpConfigured(settings),
    // True when mail goes out through the hosting pool's shared relay, not
    // the client's own SMTP.
    smtp_relayed: settings.relayed,
    notify_email_configured: isNotifyEmailConfigured(settings),
    turnstile_configured: isTurnstileConfigured(),
    posts: {
      published: counts.published || 0,
      draft: counts.draft || 0,
    },
    // Outcome of the last contact-form notification e-mail, or null if this
    // process has not attempted one. Error class only (e.g. "EAUTH") — SMTP
    // rejection strings routinely echo the username back.
    last_contact_email: getLastContactEmail(),
    // Same, for the confirmation copy sent back to the visitor. Separate from
    // last_contact_email above since the two sends go to different
    // recipients and can fail independently.
    last_visitor_email: getLastVisitorEmail(),
  });
});

// GET /api/site/backup — the whole site's data as one .tar.gz, for the
// maintenance agent's daily backup (it keeps the last three).
//
// The archive holds `app.db` (a consistent snapshot, not a file copy),
// `uploads/` and `backup.json`; src/backup/site-backup.js says why each and
// how. It is the most sensitive response this server can give: the database
// carries the panel password, the JWT secret, the client's API keys and every
// customer's messages and orders. Same panel token as /status, never cached.
//
// One at a time per process: a second request gets a 503 instead of a second
// full copy of the database on disk. The client leaving aborts the work, and
// the temp directory is removed whatever happens.
let backupRunning = false;

router.get("/backup", requireAuth, asyncHandler(async (req, res) => {
  if (backupRunning) {
    return res.status(503).json({ error: "backup_in_progress" });
  }
  backupRunning = true;
  const abort = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) abort.abort(new Error("client_closed"));
  };
  res.on("close", onClose);
  let backup;
  try {
    backup = await createSiteBackup({
      db,
      uploadsDir,
      workParent: dirname(DB_PATH),
      version: APP_VERSION,
      signal: abort.signal,
    });
    res.set({
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="${backupFilename()}"`,
      "Content-Length": String(backup.size),
      "X-Backup-Sha256": backup.sha256,
      "Cache-Control": "private, no-store",
    });
    await pipeline(createReadStream(backup.path), res);
  } catch (err) {
    // The client left: there is nobody to answer.
    if (abort.signal.aborted) return;
    console.error(`[backup] failed: ${err.code || err.name}: ${err.message}`);
    if (!res.headersSent) res.status(500).json({ error: "backup_failed" });
    else res.destroy(err);
  } finally {
    res.off("close", onClose);
    await backup?.cleanup();
    backupRunning = false;
  }
}));

// Rate limit for /notify. The legitimate caller is the maintenance agent's
// monthly report — one call a month — so a handful a day is generous by orders
// of magnitude while still meaning a leaked panel password cannot turn a
// client's site into a mailer.
const notifyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 10,
  message: "Demasiadas notificaciones enviadas, inténtalo mañana.",
});

const MAX_SUBJECT = 200;
const MAX_BODY = 50000;

// POST /api/site/notify — send an operational e-mail to the site owner.
// Body: { subject, body_markdown }. Goes out through the instance's own SMTP
// (src/mail/mailer.js, the same pathway the contact form uses) to its
// configured notify_email. The recipient is never taken from the request:
// this endpoint reaches the site owner and nobody else, so a stolen panel
// token cannot aim it at a third party.
router.post("/notify", requireAuth, notifyLimiter, asyncHandler(async (req, res) => {
  const subject =
    typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const bodyMarkdown =
    typeof req.body?.body_markdown === "string"
      ? req.body.body_markdown.trim()
      : "";

  if (!subject || !bodyMarkdown) {
    return res.status(400).json({
      error: "invalid_body",
      message: "subject y body_markdown son obligatorios",
    });
  }
  if (subject.length > MAX_SUBJECT || bodyMarkdown.length > MAX_BODY) {
    return res.status(400).json({
      error: "invalid_body",
      message: "subject o body_markdown demasiado largo",
    });
  }

  const settings = getMailSettings();
  if (!isSmtpConfigured(settings) || !isNotifyEmailConfigured(settings)) {
    return res.status(503).json({
      error: "smtp_not_configured",
      message: "El envío de email no está configurado en esta instalación",
    });
  }

  // Optional blind copy for BigLobster's maintenance agent. The address is
  // env-only, never read from the request: a stolen panel token cannot aim the
  // copy at a third party.
  const operatorEmail = (process.env.OPERATOR_EMAIL || "").trim();
  const operatorCopied = req.body?.operator_copy === true && operatorEmail !== "";

  try {
    await sendMail(
      {
        from: fromHeader(settings, getConfig("company_name")),
        to: settings.notifyEmail,
        ...(operatorCopied ? { bcc: operatorEmail } : {}),
        subject,
        // Plain text keeps the markdown source readable in any client; the
        // HTML part goes through the site's own markdown pipeline, so this
        // endpoint adds no second sanitizer to keep in sync.
        text: bodyMarkdown,
        html: formatContent(bodyMarkdown),
      },
      settings,
    );
    res.json({ success: true, operator_copied: operatorCopied });
  } catch (err) {
    // Unlike the contact form, this failure is surfaced: the caller is a
    // monitoring agent whose whole job is to notice it.
    console.error("Error enviando notificación:", err.message);
    res.status(502).json({
      error: "send_failed",
      message: "No se pudo enviar el email de notificación",
    });
  }
}));

const MODELS_TIMEOUT_MS = 15_000;

// GET /api/site/models?q=term — proxy OpenRouter model list
router.get("/models", requireAuth, asyncHandler(async (req, res) => {
  const q = (req.query.q || "").toLowerCase().trim();
  const apiKey =
    process.env.OPENROUTER_API_KEY?.trim() ||
    getConfig("openrouter_api_key")?.trim();
  try {
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
    const response = await fetch("https://openrouter.ai/api/v1/models", {
      headers,
      // Same reason as the completions call in chat.js: Node's fetch waits
      // forever by default, and the panel's model picker blocks on this.
      signal: AbortSignal.timeout(MODELS_TIMEOUT_MS),
    });
    const data = await response.json();
    let models = (data.data || []).map((m) => ({
      id: m.id,
      name: m.name || m.id,
      pricing: m.pricing || null,
    }));
    if (q)
      models = models.filter(
        (m) =>
          m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q),
      );
    res.json({ models: models.slice(0, 30) });
  } catch (err) {
    console.error("Models fetch error:", err);
    res
      .status(500)
      .json({ error: "No se pudo obtener la lista de modelos", models: [] });
  }
}));

export default router;
