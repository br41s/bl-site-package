import { Router } from "express";
import db from "../db/database.js";
import { requireAuth } from "../middleware/auth.js";

// Notices BigLobster's automation (Hermes) leaves in a customer's panel —
// "your chat assistant is live", "your phone receptionist needs its number".
// One row per key, so a re-run of the same step does not pile up duplicates.
//
// Identical content is a no-op on purpose: a retry must never bring back a
// notice the customer already dismissed. Changed content clears dismissed_at
// and shows it again, because that is news the customer has not seen.
const router = Router();

const KEY_PATTERN = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
const LEVELS = ["info", "success", "warning"];
const MAX_TITLE = 120;
const MAX_TEXT = 1000;
const MAX_LINK = 500;

function invalid(res, message) {
  return res.status(400).json({ error: "invalid_body", message });
}

// Absent, null or "" means no link. Anything else must be an absolute https
// URL: the panel renders it as a link on the overview page, so a relative
// path or a javascript: scheme has no business getting in.
function normalizeLink(link) {
  if (link === undefined || link === null || link === "") return { ok: true, value: null };
  if (typeof link !== "string") return { ok: false, message: "link debe ser una URL https" };
  if (link.length > MAX_LINK) return { ok: false, message: "link no puede superar los 500 caracteres" };
  let parsed;
  try {
    parsed = new URL(link);
  } catch {
    return { ok: false, message: "link no es una URL válida" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, message: "link debe ser una URL https" };
  }
  return { ok: true, value: link };
}

function getNotice(key) {
  return db.prepare("SELECT * FROM site_notices WHERE key = ?").get(key);
}

router.get("/", requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT * FROM site_notices
       WHERE dismissed_at IS NULL
       ORDER BY updated_at DESC, key ASC`,
    )
    .all();
  res.json({ notices: rows });
});

router.post("/", requireAuth, (req, res) => {
  const body = req.body || {};
  const { key, level, title, text } = body;

  if (typeof key !== "string" || !KEY_PATTERN.test(key)) {
    return invalid(res, "key debe ser minúsculas, números o . _ : - (máximo 64 caracteres)");
  }
  if (!LEVELS.includes(level)) {
    return invalid(res, "level debe ser info, success o warning");
  }
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  if (trimmedTitle.length < 1 || trimmedTitle.length > MAX_TITLE) {
    return invalid(res, "title es obligatorio y no puede superar los 120 caracteres");
  }
  const trimmedText = typeof text === "string" ? text.trim() : "";
  if (trimmedText.length < 1 || trimmedText.length > MAX_TEXT) {
    return invalid(res, "text es obligatorio y no puede superar los 1000 caracteres");
  }
  const link = normalizeLink(body.link);
  if (!link.ok) return invalid(res, link.message);

  const existing = getNotice(key);
  if (!existing) {
    db.prepare(
      `INSERT INTO site_notices (key, level, title, text, link)
       VALUES (@key, @level, @title, @text, @link)`,
    ).run({ key, level, title: trimmedTitle, text: trimmedText, link: link.value });
    return res.json({ success: true, changed: true, notice: getNotice(key) });
  }

  // Nothing to do: touching updated_at (or dismissed_at) here would undo a
  // dismissal every time the automation re-runs.
  const unchanged =
    existing.level === level &&
    existing.title === trimmedTitle &&
    existing.text === trimmedText &&
    existing.link === link.value;
  if (unchanged) {
    return res.json({ success: true, changed: false, notice: existing });
  }

  db.prepare(
    `UPDATE site_notices
     SET level = @level, title = @title, text = @text, link = @link,
         updated_at = datetime('now'), dismissed_at = NULL
     WHERE key = @key`,
  ).run({ key, level, title: trimmedTitle, text: trimmedText, link: link.value });

  res.json({ success: true, changed: true, notice: getNotice(key) });
});

router.post("/:key/dismiss", requireAuth, (req, res) => {
  const key = req.params.key;
  if (!KEY_PATTERN.test(key)) return res.status(404).json({ error: "not_found" });

  const existing = getNotice(key);
  if (!existing) return res.status(404).json({ error: "not_found" });

  // Already dismissed keeps its original timestamp: the first dismissal is
  // the one that happened.
  db.prepare(
    "UPDATE site_notices SET dismissed_at = datetime('now') WHERE key = ? AND dismissed_at IS NULL",
  ).run(key);

  res.json({ success: true });
});

export default router;
