import { Router } from "express";
import jwt from "jsonwebtoken";
import { verifyJWT } from "../middleware/auth.js";
import db, { getConfig } from "../db/database.js";
import { hashContent } from "../utils/text.js";
import { scheduleRebuild } from "../build/rebuild.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { translateFields } from "../content/translate.js";
import { getAgentApiKey, getAgentModel } from "../ai/agent-config.js";
import { currentLanguages, translateLimiter } from "./site.js";
import { blogPostPath } from "../i18n/languages.js";
import loadI18n from "../i18n/load-i18n.js";

const router = Router();

function generateSlug(title) {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

// A slug free on this site: the generated one, plus a numeric suffix if it is
// already taken. Used by every path that creates a post (the panel and the
// translation of an existing one).
function uniqueSlug(title) {
  let slug = generateSlug(title);
  let suffix = 0;
  while (
    db
      .prepare("SELECT id FROM articles WHERE slug = ?")
      .get(slug + (suffix ? `-${suffix}` : ""))
  ) {
    suffix++;
  }
  if (suffix) slug = `${slug}-${suffix}`;
  return slug;
}

// Cap on the agent's evidence ledger, mirroring redirects.js. A proposal is
// meant to carry the handful of sources behind the claims it changes, not a
// research dump.
const MAX_EVIDENCE_JSON = 5000;
const EDIT_FIELDS = ["title", "content", "excerpt"];
// Revisions kept per article. A row holds a full article body — call it 2-8 KB
// — and on a site running the content updater, the infographic engineer and the
// maintenance agent, the same post can collect several a month forever. The
// listing endpoint only ever returns 50, so anything past that was already
// unreachable; this stops it also being unbounded weight in a client's SQLite
// file and in every backup of it.
const REVISIONS_KEPT = 50;

// Store the article's CURRENT state before something replaces it.
//
// Must be called inside the same transaction as the write it precedes. On its
// own it is not a safety feature: a snapshot that commits while the update
// that supersedes it rolls back describes a replacement that never happened,
// which is worse than having no history, because someone would trust it.
//
// `author` is a self-declared label, not an identity. Every agent on a rented
// site authenticates with the same panel password, so the server cannot tell
// them apart and does not pretend to. It is here so a human reading the list
// can see "content-updater" and go look at that agent's report — never for an
// authorization decision.
function snapshotRevision(articleId, author) {
  const current = db.prepare("SELECT * FROM articles WHERE id = ?").get(articleId);
  if (!current) return null;
  db.prepare(
    `INSERT INTO article_revisions (article_id, title, content, excerpt, content_hash, author)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    articleId,
    current.title,
    current.content,
    current.excerpt,
    current.content_hash || hashContent(current.content),
    author || null,
  );
  // Trim in the same transaction as the insert, so the cap is a property of
  // the table rather than a job someone has to remember to run.
  db.prepare(
    `DELETE FROM article_revisions
      WHERE article_id = ?
        AND id NOT IN (
          SELECT id FROM article_revisions
           WHERE article_id = ? ORDER BY id DESC LIMIT ?
        )`,
  ).run(articleId, articleId, REVISIONS_KEPT);
  return current;
}

// The live fingerprint of an article, falling back to computing it for rows
// written before the column existed (the backfill in database.js covers rows
// present at upgrade time; this covers anything that slipped past).
function liveHash(article) {
  return article.content_hash || hashContent(article.content);
}

function readAuthor(req) {
  const raw = req.body?.author;
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 80) : null;
}

// Resolve a stored article lang (NULL/"" = default language) to a language code.
function resolveArticleLang(storedLang) {
  const { default: def } = currentLanguages();
  if (!storedLang) return def;
  const v = String(storedLang).trim().toLowerCase();
  return v || def;
}

// Each row with the public path the site serves it at, or url: null when no
// page is built for it: not published, or its language is not live yet (a
// non-default language goes live once its home title is translated; see
// resolveI18n). Same rule as site/_data/articles.js, which builds the pages.
function withPublicUrl(rows) {
  const i18n = loadI18n();
  const live = new Set(i18n.languages.map((l) => l.code));
  return rows.map((a) => {
    const lang = resolveArticleLang(a.lang);
    const url =
      a.status === "published" && live.has(lang)
        ? blogPostPath(a.slug, lang, i18n.default)
        : null;
    return { ...a, url };
  });
}

// Validate/normalise the lang a caller wants to store. ""/absent/default -> NULL
// (the row belongs to the default language); an enabled non-default code is kept.
function resolvePostLang(rawLang) {
  const { default: def, codes } = currentLanguages();
  if (rawLang === undefined || rawLang === null) {
    return { ok: true, lang: null, resolved: def, provided: false };
  }
  if (typeof rawLang !== "string") return { ok: false, error: "Idioma no válido" };
  const lang = rawLang.trim().toLowerCase();
  if (lang === "" || lang === def) {
    return { ok: true, lang: null, resolved: def, provided: true };
  }
  if (codes.includes(lang)) return { ok: true, lang, resolved: lang, provided: true };
  return { ok: false, error: "Idioma no válido" };
}

// Resolve and validate translation_of. Returns the original article id to store
// (or null). Translations point at the original, never at another translation;
// the group (original + its translations) may contain at most one post per
// resolved language.
function resolveTranslationOf(raw, newResolvedLang, excludeId = null) {
  if (raw === undefined) return { ok: true, value: null, provided: false };
  if (raw === null) return { ok: true, value: null, provided: true };

  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, status: 400, error: "Artículo no encontrado" };
  }
  const target = db
    .prepare("SELECT id, lang, translation_of FROM articles WHERE id = ?")
    .get(id);
  if (!target) return { ok: false, status: 400, error: "Artículo no encontrado" };

  // If the target is itself a translation, point at its original instead.
  const originalId = target.translation_of != null ? target.translation_of : target.id;
  if (excludeId != null && originalId === excludeId) {
    return { ok: false, status: 400, error: "Un artículo no puede ser traducción de sí mismo" };
  }

  const original = db
    .prepare("SELECT id, lang, translation_of FROM articles WHERE id = ?")
    .get(originalId);
  if (!original || original.translation_of != null) {
    return { ok: false, status: 400, error: "Artículo no encontrado" };
  }

  const members = [
    original,
    ...db
      .prepare("SELECT id, lang FROM articles WHERE translation_of = ?")
      .all(originalId),
  ];
  for (const member of members) {
    if (excludeId != null && member.id === excludeId) continue;
    if (resolveArticleLang(member.lang) === newResolvedLang) {
      return {
        ok: false,
        status: 409,
        error: "Ya existe una traducción en ese idioma",
      };
    }
  }

  return { ok: true, value: originalId, provided: true };
}

// Reject an evidence ledger that isn't storable. Returns the string to store,
// or throws a message for the 400.
function normalizeEvidence(evidence) {
  if (evidence === undefined || evidence === null) return null;
  const json = typeof evidence === "string" ? evidence : JSON.stringify(evidence);
  if (json.length > MAX_EVIDENCE_JSON)
    throw new Error(`evidence supera ${MAX_EVIDENCE_JSON} caracteres`);
  try {
    JSON.parse(json);
  } catch {
    throw new Error("evidence debe ser JSON válido");
  }
  return json;
}

// Is this request carrying a valid panel JWT? Read-only routes use this to
// decide whether drafts are visible; it never rejects on its own (unlike
// verifyJWT), because an anonymous caller is legitimate here — it just sees
// less. Accepts the token as a Bearer header or the panel's x-panel-token.
function isAuthenticated(req) {
  const authHeader = req.headers["authorization"];
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  const panelToken = req.headers["x-panel-token"];
  const token = bearer || (typeof panelToken === "string" ? panelToken : null);
  if (!token) return false;

  const secret = process.env.JWT_SECRET || getConfig("jwt_secret");
  if (!secret) return false;
  try {
    jwt.verify(token, secret);
    return true;
  } catch {
    return false;
  }
}

// GET /api/blog/posts — list (public: only published; authenticated: all)
router.get("/posts", (req, res) => {
  const isAuth = isAuthenticated(req);

  const articles = isAuth
    ? db.prepare("SELECT * FROM articles ORDER BY created_at DESC").all()
    : db
        .prepare(
          "SELECT * FROM articles WHERE status = 'published' ORDER BY created_at DESC",
        )
        .all();
  res.json({ posts: withPublicUrl(articles) });
});

// GET /api/blog/posts/:slug — single article by slug or id
// (public: published only; authenticated: drafts too)
router.get("/posts/:slug", (req, res) => {
  const article = db
    .prepare("SELECT * FROM articles WHERE slug = ? OR id = ?")
    .get(req.params.slug, req.params.slug);
  // Drafts are only for the panel and the client's own rented agents. Slugs
  // are generated from titles and so are guessable, which previously made
  // every unpublished post world-readable. An anonymous caller gets the same
  // 404 as a slug that doesn't exist, so the response never confirms that a
  // hidden post is there.
  if (!article || (article.status !== "published" && !isAuthenticated(req)))
    return res.status(404).json({ error: "Artículo no encontrado" });
  res.json(withPublicUrl([article])[0]);
});

// "Hide from Google" belongs to the post, not to one language of it: hiding the
// Spanish original and leaving its English translation indexed would leave the
// same content in Google. So the original and its translations share the flag.
function setGoogleNoindex(articleId, hidden) {
  const { group } = db
    .prepare("SELECT COALESCE(translation_of, id) AS \"group\" FROM articles WHERE id = ?")
    .get(articleId);
  db.prepare("UPDATE articles SET google_noindex = ? WHERE id = ? OR translation_of = ?").run(
    hidden ? 1 : 0,
    group,
    group,
  );
}

// A post that has just joined a translation group takes the original's flag.
function inheritGoogleNoindex(articleId) {
  db.prepare(
    `UPDATE articles SET google_noindex =
       (SELECT o.google_noindex FROM articles o WHERE o.id = articles.translation_of)
     WHERE id = ? AND translation_of IS NOT NULL`,
  ).run(articleId);
}

// POST /api/blog/posts — create
router.post("/posts", verifyJWT, (req, res) => {
  const { title, content, excerpt, status = "draft", cta_url, cta_label, image_url, image_alt, badges } = req.body;
  if (!title || !content)
    return res.status(400).json({ error: "Título y contenido requeridos" });
  if (cta_url) {
    try {
      new URL(cta_url);
    } catch {
      return res.status(400).json({ error: "cta_url no es una URL válida" });
    }
  }

  const langResult = resolvePostLang(req.body.lang);
  if (!langResult.ok) return res.status(400).json({ error: langResult.error });

  const trResult = resolveTranslationOf(req.body.translation_of, langResult.resolved);
  if (!trResult.ok) return res.status(trResult.status).json({ error: trResult.error });

  const slug = uniqueSlug(title);

  const result = db
    .prepare(
      "INSERT INTO articles (title, slug, content, excerpt, status, cta_url, cta_label, image_url, image_alt, badges, content_hash, lang, translation_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      title,
      slug,
      content,
      excerpt || "",
      status,
      cta_url || null,
      cta_label || null,
      image_url || null,
      image_alt || null,
      badges || null,
      hashContent(content),
      langResult.lang,
      trResult.value,
    );
  inheritGoogleNoindex(result.lastInsertRowid);

  const article = db
    .prepare("SELECT * FROM articles WHERE id = ?")
    .get(result.lastInsertRowid);
  scheduleRebuild();
  res.status(201).json({ success: true, id: article.id, ...article });
});

// Translate one original post into every other enabled language, one
// OpenRouter call per language, all in parallel. The original is never
// modified; a language that fails leaves no row behind, so a retry can try
// again from scratch.
//
// The re-check and the INSERT run synchronously after the awaits (SQLite is
// synchronous), so two calls racing on the same post still produce one row
// per language: the loser reports it as skipped.
export async function translateArticleGroup(articleId, { refresh = false } = {}) {
  const article = db.prepare("SELECT * FROM articles WHERE id = ?").get(articleId);
  if (!article) return { ok: false, code: "not_found" };
  if (article.translation_of != null) return { ok: false, code: "is_translation" };

  const { default: def, codes } = currentLanguages();
  const sourceLang = resolveArticleLang(article.lang);
  const targets = codes.filter((code) => code !== sourceLang);
  if (!targets.length) {
    return { ok: true, created: [], updated: [], failed: [], skipped: [] };
  }

  const members = db
    .prepare("SELECT * FROM articles WHERE translation_of = ?")
    .all(article.id);
  const byLang = new Map();
  for (const member of members) byLang.set(resolveArticleLang(member.lang), member);

  const jobs = [];
  const skipped = [];
  for (const lang of targets) {
    const member = byLang.get(lang);
    if (member && !refresh) {
      skipped.push({ lang, reason: "exists" });
      continue;
    }
    jobs.push({ lang, member });
  }
  if (!jobs.length) return { ok: true, created: [], updated: [], failed: [], skipped };

  const apiKey = getAgentApiKey();
  if (!apiKey) return { ok: false, code: "no_api_key" };
  const model = getAgentModel();

  const fields = {
    title: article.title,
    excerpt: article.excerpt,
    content: article.content,
    cta_label: article.cta_label,
    image_alt: article.image_alt,
  };

  const results = await Promise.all(
    jobs.map(async (job) => ({
      job,
      result: await translateFields({
        fields,
        from: sourceLang,
        to: job.lang,
        apiKey,
        model,
      }),
    })),
  );

  const created = [];
  const updated = [];
  const failed = [];

  for (const { job, result } of results) {
    const { lang } = job;
    if (!result.ok) {
      failed.push({ lang, error: result.error, ...(result.detail ? { detail: result.detail } : {}) });
      continue;
    }

    const translated = result.fields;
    const rowLang = lang === def ? null : lang;

    if (job.member) {
      snapshotRevision(job.member.id, "translation");
      db.prepare(
        `UPDATE articles SET
          title = ?,
          content = ?,
          excerpt = ?,
          cta_url = ?,
          cta_label = ?,
          image_url = ?,
          image_alt = ?,
          badges = ?,
          content_hash = ?,
          updated_at = datetime('now')
        WHERE id = ?`,
      ).run(
        translated.title,
        translated.content,
        translated.excerpt || "",
        article.cta_url || null,
        translated.cta_label || null,
        article.image_url || null,
        translated.image_alt || null,
        article.badges || null,
        hashContent(translated.content),
        job.member.id,
      );
      updated.push({ lang, id: job.member.id });
      continue;
    }

    // Another call may have inserted this language while we waited on the
    // model; from here to the INSERT nothing awaits, so it cannot happen
    // again in between.
    const current = db
      .prepare("SELECT id, lang FROM articles WHERE translation_of = ?")
      .all(article.id);
    if (current.some((member) => resolveArticleLang(member.lang) === lang)) {
      skipped.push({ lang, reason: "exists" });
      continue;
    }

    const slug = uniqueSlug(translated.title);
    const result2 = db
      .prepare(
        "INSERT INTO articles (title, slug, content, excerpt, status, cta_url, cta_label, image_url, image_alt, badges, content_hash, lang, translation_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        translated.title,
        slug,
        translated.content,
        translated.excerpt || "",
        article.status,
        article.cta_url || null,
        translated.cta_label || null,
        article.image_url || null,
        translated.image_alt || null,
        article.badges || null,
        hashContent(translated.content),
        rowLang,
        article.id,
      );
    inheritGoogleNoindex(result2.lastInsertRowid);
    created.push({ lang, id: result2.lastInsertRowid, slug });
  }

  if (created.length || updated.length) scheduleRebuild();
  return { ok: true, created, updated, failed, skipped };
}

// POST /api/blog/posts/:id/translate — publish the post in every other
// enabled language. Authenticated and rate-limited: each call spends the
// client's OpenRouter credit.
router.post(
  "/posts/:id/translate",
  verifyJWT,
  translateLimiter,
  asyncHandler(async (req, res) => {
    let refresh = false;
    if (req.body?.refresh !== undefined) {
      if (typeof req.body.refresh !== "boolean") {
        return res.status(400).json({ error: "refresh debe ser booleano" });
      }
      refresh = req.body.refresh;
    }

    const result = await translateArticleGroup(req.params.id, { refresh });
    if (!result.ok) {
      if (result.code === "not_found") {
        return res.status(404).json({ error: "Artículo no encontrado" });
      }
      if (result.code === "is_translation") {
        return res
          .status(400)
          .json({ error: "Traduce el artículo original, no una traducción" });
      }
      return res.status(400).json({ error: "no_api_key" });
    }

    res.json({
      success: true,
      created: result.created,
      updated: result.updated,
      failed: result.failed,
      skipped: result.skipped,
    });
  }),
);

// PUT /api/blog/posts/:id — update
//
// Unchanged for every existing caller: the panel, the infographic engineer and
// the maintenance agent all keep working exactly as before. Two things now
// happen around the write.
//
// `base_hash` is OPTIONAL and enforced only when sent. Making it mandatory
// would have been the stricter design and the wrong one — it would break every
// current writer on the day of the upgrade to protect them from a collision
// they mostly do not have. An agent that sends it gets the guard; one that does
// not is exactly where it was.
//
// A revision is taken unconditionally, because the caller who most needs an
// undo is precisely the one who did not think to ask for one.
router.put("/posts/:id", verifyJWT, (req, res) => {
  const { title, content, excerpt, status, cta_url, cta_label, image_url, image_alt, badges, base_hash } = req.body;
  const article = db
    .prepare("SELECT * FROM articles WHERE id = ?")
    .get(req.params.id);
  if (!article)
    return res.status(404).json({ error: "Artículo no encontrado" });
  const { google_noindex: googleNoindex } = req.body;
  if (googleNoindex !== undefined && typeof googleNoindex !== "boolean") {
    return res.status(400).json({ error: "google_noindex debe ser true o false" });
  }
  if (cta_url) {
    try {
      new URL(cta_url);
    } catch {
      return res.status(400).json({ error: "cta_url no es una URL válida" });
    }
  }
  if (base_hash && base_hash !== liveHash(article)) {
    return res.status(409).json({
      error:
        "El artículo ha cambiado desde que lo leíste. Vuelve a leerlo y reescribe el cambio sobre la versión actual.",
      current_hash: liveHash(article),
    });
  }

  const langResult = resolvePostLang(req.body.lang);
  if (!langResult.ok) return res.status(400).json({ error: langResult.error });

  const nextResolvedLang = langResult.provided
    ? langResult.resolved
    : resolveArticleLang(article.lang);

  const trResult = resolveTranslationOf(req.body.translation_of, nextResolvedLang, article.id);
  if (!trResult.ok) return res.status(trResult.status).json({ error: trResult.error });

  // An original that already has translations cannot itself become a translation
  // (that would leave its translations pointing at a non-original).
  if (trResult.provided && trResult.value != null) {
    const hasChildren = db
      .prepare("SELECT 1 FROM articles WHERE translation_of = ? LIMIT 1")
      .get(article.id);
    if (hasChildren) {
      return res.status(400).json({ error: "El artículo original tiene traducciones vinculadas" });
    }
  }

  // When the language changes but translation_of does not, the post may already
  // belong to a group; make sure the new language is not already taken there.
  if (langResult.provided && !trResult.provided) {
    const effectiveTranslationOf = article.translation_of ?? null;
    const groupOriginalId = effectiveTranslationOf != null ? effectiveTranslationOf : article.id;
    const groupMembers = db
      .prepare("SELECT id, lang FROM articles WHERE id = ? OR translation_of = ?")
      .all(groupOriginalId, groupOriginalId)
      .filter((m) => m.id !== article.id);
    for (const member of groupMembers) {
      if (resolveArticleLang(member.lang) === nextResolvedLang) {
        return res.status(409).json({ error: "Ya existe una traducción en ese idioma" });
      }
    }
  }

  const nextLang = langResult.provided ? langResult.lang : article.lang;
  const nextTranslationOf = trResult.provided ? trResult.value : article.translation_of;

  const author = readAuthor(req);
  // Hiding a post from Google changes none of its text, so on its own it leaves
  // no revision: the client would find identical versions in the history.
  const onlyVisibility =
    googleNoindex !== undefined &&
    Object.keys(req.body).every((key) => ["google_noindex", "author", "base_hash"].includes(key));
  const apply = db.transaction(() => {
    if (onlyVisibility) {
      setGoogleNoindex(article.id, googleNoindex);
      return;
    }
    snapshotRevision(article.id, author);
    db.prepare(
      `UPDATE articles SET
        title = COALESCE(?, title),
        content = COALESCE(?, content),
        excerpt = COALESCE(?, excerpt),
        status = COALESCE(?, status),
        cta_url = COALESCE(?, cta_url),
        cta_label = COALESCE(?, cta_label),
        image_url = COALESCE(?, image_url),
        image_alt = COALESCE(?, image_alt),
        badges = COALESCE(?, badges),
        lang = ?,
        translation_of = ?,
        updated_at = datetime('now')
      WHERE id = ?`,
    ).run(
      title,
      content,
      excerpt,
      status,
      cta_url,
      cta_label,
      image_url,
      image_alt,
      badges,
      nextLang,
      nextTranslationOf,
      req.params.id,
    );
    // Recomputed from what actually landed, not from the request: COALESCE
    // means a caller who sent no content still has its old body, and hashing
    // the request would fingerprint a body that is not there.
    const after = db.prepare("SELECT content FROM articles WHERE id = ?").get(req.params.id);
    db.prepare("UPDATE articles SET content_hash = ? WHERE id = ?").run(
      hashContent(after.content),
      req.params.id,
    );
    if (trResult.provided) inheritGoogleNoindex(article.id);
    if (googleNoindex !== undefined) setGoogleNoindex(article.id, googleNoindex);
  });
  apply();

  scheduleRebuild();
  res.json({
    success: true,
    ...db.prepare("SELECT * FROM articles WHERE id = ?").get(req.params.id),
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Revisions and proposed edits.
//
// Everything above this line serves agents that ADD: a post that did not
// exist, a block inserted into one. The content updater is the first agent
// whose whole job is changing prose that is already live and already correct,
// and for that "last writer wins, no undo, no review" stops being tolerable.
//
// The shape is taken from redirects.js, which solved the same problem for
// paths: a proposal always lands pending however good its evidence, the
// server re-checks at apply time rather than trusting what the caller
// asserted when it wrote, and publishing is a separate explicit call.
// ─────────────────────────────────────────────────────────────────────────

// GET /api/blog/posts/:id/revisions — what this article used to say.
router.get("/posts/:id/revisions", verifyJWT, (req, res) => {
  const article = db.prepare("SELECT id FROM articles WHERE id = ?").get(req.params.id);
  if (!article) return res.status(404).json({ error: "Artículo no encontrado" });
  const revisions = db
    .prepare(
      `SELECT id, article_id, title, excerpt, content_hash, author, created_at
       FROM article_revisions WHERE article_id = ? ORDER BY id DESC LIMIT 50`,
    )
    .all(req.params.id);
  res.json({ revisions });
});

// GET /api/blog/revisions/:id — one revision, body included.
// Split from the list above so listing the history of a long article stays
// cheap; a panel showing 50 rows does not want 50 article bodies.
router.get("/revisions/:id", verifyJWT, (req, res) => {
  const revision = db.prepare("SELECT * FROM article_revisions WHERE id = ?").get(req.params.id);
  if (!revision) return res.status(404).json({ error: "Revisión no encontrada" });
  res.json(revision);
});

// POST /api/blog/posts/:id/revert — restore a previous revision.
//
// Itself snapshotted, so an accidental revert is as recoverable as the edit
// that prompted it. A one-way undo is a second way to lose the text.
router.post("/posts/:id/revert", verifyJWT, (req, res) => {
  const { revision_id } = req.body || {};
  const article = db.prepare("SELECT * FROM articles WHERE id = ?").get(req.params.id);
  if (!article) return res.status(404).json({ error: "Artículo no encontrado" });

  const revision = revision_id
    ? db.prepare("SELECT * FROM article_revisions WHERE id = ?").get(revision_id)
    : db
        .prepare("SELECT * FROM article_revisions WHERE article_id = ? ORDER BY id DESC LIMIT 1")
        .get(req.params.id);
  if (!revision) return res.status(404).json({ error: "Revisión no encontrada" });
  if (revision.article_id !== article.id)
    return res.status(400).json({ error: "Esa revisión pertenece a otro artículo" });

  const author = readAuthor(req);
  const apply = db.transaction(() => {
    snapshotRevision(article.id, author || "revert");
    db.prepare(
      `UPDATE articles SET title = ?, content = ?, excerpt = ?, content_hash = ?,
         updated_at = datetime('now') WHERE id = ?`,
    ).run(
      revision.title,
      revision.content,
      revision.excerpt,
      hashContent(revision.content),
      article.id,
    );
  });
  apply();

  scheduleRebuild();
  res.json({
    success: true,
    reverted_to: revision.id,
    ...db.prepare("SELECT * FROM articles WHERE id = ?").get(article.id),
  });
});

// POST /api/blog/posts/:id/propose — submit a rewrite for a human to approve.
//
// base_hash is REQUIRED here, unlike on PUT. A proposal sits in the queue for
// as long as it takes someone to read it, which is exactly the window in which
// another agent or the client edits the same article — so a proposal that
// cannot say which version it was written against cannot be applied safely at
// any later point, and there is no existing caller to keep working.
router.post("/posts/:id/propose", verifyJWT, (req, res) => {
  const { title, content, excerpt, reason, evidence, base_hash } = req.body || {};
  const article = db.prepare("SELECT * FROM articles WHERE id = ?").get(req.params.id);
  if (!article) return res.status(404).json({ error: "Artículo no encontrado" });

  if (!title && !content && !excerpt)
    return res.status(400).json({ error: "Nada que proponer: envía title, content o excerpt" });
  if (!base_hash)
    return res.status(400).json({ error: "base_hash es obligatorio (el content_hash del artículo que leíste)" });
  if (base_hash !== liveHash(article))
    return res.status(409).json({
      error: "El artículo ha cambiado desde que lo leíste. Vuelve a leerlo antes de proponer.",
      current_hash: liveHash(article),
    });

  let evidenceJson;
  try {
    evidenceJson = normalizeEvidence(evidence);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const result = db
    .prepare(
      `INSERT INTO article_edits (article_id, title, content, excerpt, reason, evidence, base_hash, author)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      article.id,
      title || null,
      content || null,
      excerpt || null,
      reason || null,
      evidenceJson,
      base_hash,
      readAuthor(req),
    );

  res.status(201).json({
    success: true,
    id: result.lastInsertRowid,
    status: "pending",
    message: "Propuesta guardada. No es visible en la web hasta que alguien la aprueba.",
  });
});

// GET /api/blog/edits — the review queue.
router.get("/edits", verifyJWT, (req, res) => {
  const status = ["pending", "applied", "rejected"].includes(req.query.status)
    ? req.query.status
    : null;
  const rows = status
    ? db
        .prepare("SELECT * FROM article_edits WHERE status = ? ORDER BY updated_at DESC")
        .all(status)
    : db.prepare("SELECT * FROM article_edits ORDER BY updated_at DESC").all();
  // Joined here rather than left to the caller: a queue that shows an id and
  // no title is a queue nobody reviews.
  const titled = rows.map((row) => ({
    ...row,
    article_title: db.prepare("SELECT title FROM articles WHERE id = ?").get(row.article_id)?.title || null,
  }));
  res.json({ edits: titled });
});

// POST /api/blog/edits/:id/apply — approve a proposal and publish it.
//
// The base_hash is re-checked HERE, against the article as it is right now,
// not as it was when the proposal was written. That re-check is the whole
// point of the split: the proposal was valid when submitted, and the only
// question that matters is whether it is still valid now.
router.post("/edits/:id/apply", verifyJWT, (req, res) => {
  const edit = db.prepare("SELECT * FROM article_edits WHERE id = ?").get(req.params.id);
  if (!edit) return res.status(404).json({ error: "Propuesta no encontrada" });
  if (edit.status !== "pending")
    return res.status(409).json({ error: `La propuesta ya está en estado '${edit.status}'` });

  const article = db.prepare("SELECT * FROM articles WHERE id = ?").get(edit.article_id);
  if (!article) return res.status(404).json({ error: "El artículo ya no existe" });

  if (edit.base_hash !== liveHash(article)) {
    // Left pending on purpose. Refusing to apply is not the same as deciding
    // the proposal was wrong — the content of it may still be exactly right,
    // and that is a judgement for the person reading it, not for this check.
    return res.status(409).json({
      error:
        "El artículo ha cambiado desde que se redactó la propuesta. Revísala contra la versión actual antes de aplicarla.",
      current_hash: liveHash(article),
      proposal_base_hash: edit.base_hash,
    });
  }

  const apply = db.transaction(() => {
    snapshotRevision(article.id, edit.author || "article_edit");
    db.prepare(
      `UPDATE articles SET
        title = COALESCE(?, title),
        content = COALESCE(?, content),
        excerpt = COALESCE(?, excerpt),
        updated_at = datetime('now')
      WHERE id = ?`,
    ).run(edit.title, edit.content, edit.excerpt, article.id);
    const after = db.prepare("SELECT content FROM articles WHERE id = ?").get(article.id);
    db.prepare("UPDATE articles SET content_hash = ? WHERE id = ?").run(
      hashContent(after.content),
      article.id,
    );
    db.prepare(
      "UPDATE article_edits SET status = 'applied', updated_at = datetime('now') WHERE id = ?",
    ).run(edit.id);
  });
  apply();

  scheduleRebuild();
  res.json({
    success: true,
    ...db.prepare("SELECT * FROM articles WHERE id = ?").get(article.id),
  });
});

// POST /api/blog/edits/:id/reject
router.post("/edits/:id/reject", verifyJWT, (req, res) => {
  const edit = db.prepare("SELECT * FROM article_edits WHERE id = ?").get(req.params.id);
  if (!edit) return res.status(404).json({ error: "Propuesta no encontrada" });
  if (edit.status !== "pending")
    return res.status(409).json({ error: `La propuesta ya está en estado '${edit.status}'` });

  const note = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 500) : null;
  db.prepare(
    `UPDATE article_edits SET status = 'rejected',
       reason = COALESCE(?, reason), updated_at = datetime('now') WHERE id = ?`,
  ).run(note, edit.id);
  res.json({ success: true, id: edit.id, status: "rejected" });
});

// DELETE /api/blog/posts/:id
//
// Takes the article's history with it, in one transaction.
//
// Not housekeeping: a revision row holds the FULL body of the article it
// snapshotted, so leaving them behind means "delete" does not delete. The text
// a client removed — because it was wrong, or because someone asked them to
// take it down — would stay readable through GET /api/blog/revisions/:id for
// the life of the site. Orphan rows also have nothing to be restored onto,
// since revert resolves through the article, so they are pure weight.
router.delete("/posts/:id", verifyJWT, (req, res) => {
  const article = db.prepare("SELECT id FROM articles WHERE id = ?").get(req.params.id);
  if (!article) return res.status(404).json({ error: "Artículo no encontrado" });

  const remove = db.transaction(() => {
    db.prepare("DELETE FROM article_revisions WHERE article_id = ?").run(article.id);
    db.prepare("DELETE FROM article_edits WHERE article_id = ?").run(article.id);
    db.prepare("DELETE FROM articles WHERE id = ?").run(article.id);
  });
  remove();

  scheduleRebuild();
  res.json({ success: true });
});

export default router;
