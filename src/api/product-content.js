import { Router } from "express";
import db, { getConfig } from "../db/database.js";
import { normalizeForSearch } from "../utils/text.js";
import { requireAuth } from "../middleware/auth.js";
import { scheduleRebuild } from "../build/rebuild.js";

// The write path for product copy we own. Mounted on its own prefix rather
// than under /api/products because everything here is authenticated and
// agent-facing, while /api/products is mostly public reads.
const router = Router();

const MAX_DISPLAY_NAME = 200;
const MAX_DESCRIPTION = 20000;
const MAX_EVIDENCE = 20;
const MAX_PRIORITY = 200;
const PRIORITY_KEY = "product_sheet_priority";

// Products to write first, chosen by a person (typically the sheets Google
// already shows). Client data, so it lives in config and never in this repo.
function priorityList() {
  try {
    const skus = JSON.parse(getConfig(PRIORITY_KEY) || "[]");
    return Array.isArray(skus) ? skus.map(String) : [];
  } catch {
    return [];
  }
}

// A sheet may be published once it carries the things a good sheet has. This
// is the stop rule, and it is deliberately code rather than the model's own
// judgement: an objective checklist can be audited, re-run, and reported as a
// number, and it cannot talk itself into being finished.
//
// Note what is NOT required: a barcode. About 1,100 products in a 14,487
// catalogue have no EAN_UNIDAD at all, and refusing to ever publish those
// would quietly strand them forever. What is required is consistency — if the
// feed knows the barcode, our copy has to have recorded the same one.
function ownershipBlockers(sku, content) {
  const product = db.prepare("SELECT * FROM products WHERE sku = ?").get(sku);
  const featureCount = db
    .prepare("SELECT COUNT(*) AS n FROM product_features WHERE sku = ?")
    .get(sku).n;

  const blockers = [];
  if (!content.display_name) blockers.push("falta el título propio (display_name)");
  if (!content.description_md) blockers.push("falta el cuerpo (description_md)");
  if (featureCount === 0) blockers.push("el producto no tiene características en el feed");
  if (product.gtin && content.gtin !== product.gtin) {
    blockers.push("el EAN guardado no coincide con el del feed");
  }
  if (product.mpn && content.mpn !== product.mpn) {
    blockers.push("la referencia de fabricante no coincide con la del feed");
  }
  return blockers;
}

function feedFactsFor(sku) {
  const product = db
    .prepare("SELECT * FROM products WHERE sku = ? AND active = 1 AND feed_active = 1")
    .get(sku);
  if (!product) return null;

  return {
    product,
    features: db
      .prepare("SELECT name, value FROM product_features WHERE sku = ? ORDER BY position")
      .all(sku),
    documents: db
      .prepare("SELECT url, label FROM product_documents WHERE sku = ? ORDER BY position")
      .all(sku),
    images: db
      .prepare("SELECT url FROM product_images WHERE sku = ? ORDER BY position")
      .all(sku)
      .map((r) => r.url),
  };
}

// GET /api/product-content/queue — what to work on next.
//
// Two lists, because they are different jobs. `pending` is a sheet nobody has
// written yet; `review` is a sheet we already own whose underlying facts have
// since moved, which needs a human or a re-run rather than fresh prose.
router.get("/queue", requireAuth, (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);

  // Ordered by what a wrong answer costs and a right one earns: in stock
  // first (we cannot sell what we do not have), then by price.
  //
  // The priority list goes ahead of that, in its own order, but only for
  // products nobody has touched: the agent always takes the head of the queue,
  // so a draft held there by the list would be handed out again and again.
  const pending = db
    .prepare(
      `SELECT p.sku, p.name, p.category, p.price_cents, p.stock_qty, p.gtin, p.mpn, p.brand,
              (SELECT COUNT(*) FROM product_features f WHERE f.sku = p.sku) AS feature_count,
              (SELECT COUNT(*) FROM product_documents d WHERE d.sku = p.sku) AS document_count,
              c.status AS content_status
         FROM products p
         LEFT JOIN product_content c ON c.sku = p.sku
         LEFT JOIN (SELECT value AS sku, MIN(key) AS position
                      FROM json_each(@priority) GROUP BY value) pr
                ON pr.sku = p.sku AND c.sku IS NULL
        WHERE p.active = 1 AND p.feed_active = 1
          AND p.stock_qty > 0
          AND (c.status IS NULL
               OR c.status NOT IN ('owned', 'skipped')
               -- A skip lapses the moment the distributor changes anything we
               -- would have written from. Until then the product stays out of
               -- the queue: some products carry nothing to write a sheet from,
               -- and offering them again every morning would let unwritable
               -- items pile up at the head of the batch until nothing new ever
               -- got reached.
               OR (c.status = 'skipped'
                   AND c.source_fingerprint IS NOT p.source_fingerprint))
        -- Never-touched products first, then by value. Anything already seen —
        -- a draft, or a skip the feed has since made writable — waits behind
        -- ground nobody has covered yet.
        ORDER BY (pr.position IS NULL), pr.position,
                 (c.sku IS NOT NULL), p.price_cents DESC
        LIMIT @limit`,
    )
    .all({ limit, priority: JSON.stringify(priorityList()) });

  const review = db
    .prepare(
      `SELECT p.sku, p.name, p.price_cents, c.display_name, c.updated_at
         FROM product_content c
         JOIN products p ON p.sku = c.sku
        WHERE c.status = 'owned'
          AND c.source_fingerprint IS NOT p.source_fingerprint
        ORDER BY p.price_cents DESC
        LIMIT ?`,
    )
    .all(limit);

  const totals = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM products WHERE active = 1 AND feed_active = 1) AS products,
         (SELECT COUNT(*) FROM product_content WHERE status = 'owned') AS owned,
         (SELECT COUNT(*) FROM product_content c JOIN products p ON p.sku = c.sku
           WHERE c.status = 'owned' AND c.source_fingerprint IS NOT p.source_fingerprint) AS drifted`,
    )
    .get();

  res.json({ pending, review, totals });
});

// PUT /api/product-content/priority — which products to write first.
//
// Body: { skus: ["24600", ...] }, in the order to write them. Replaces the
// whole list; [] goes back to price order. Unknown SKUs are refused by name, so
// a typo is not silently ignored. `waiting` is how many the agent can take now:
// a product that is already written, seen, or out of stock is not among them.
//
// MUST stay above the /:sku routes (Express matches in definition order).
router.get("/priority", requireAuth, (req, res) => {
  res.json({ skus: priorityList() });
});

router.put("/priority", requireAuth, (req, res) => {
  const { skus } = req.body || {};
  if (!Array.isArray(skus) || skus.some((s) => !["string", "number"].includes(typeof s))) {
    return res.status(400).json({ error: "skus debe ser una lista de códigos de producto" });
  }
  const list = [...new Set(skus.map((s) => String(s).trim()).filter(Boolean))];
  if (list.length > MAX_PRIORITY) {
    return res.status(400).json({ error: `La lista supera ${MAX_PRIORITY} productos` });
  }

  const find = db.prepare(
    `SELECT (p.active = 1 AND p.feed_active = 1 AND p.stock_qty > 0 AND c.sku IS NULL) AS waiting
       FROM products p
       LEFT JOIN product_content c ON c.sku = p.sku
      WHERE p.sku = ?`,
  );
  const found = list.map((sku) => find.get(sku));
  const unknown = list.filter((_, i) => !found[i]);
  if (unknown.length > 0) {
    return res.status(400).json({ error: "Hay productos que no existen en el catálogo", unknown });
  }

  // No rebuild: no page reads this key.
  db.prepare(
    "INSERT OR REPLACE INTO config (key, value, updated_at) VALUES (?, ?, datetime('now'))",
  ).run(PRIORITY_KEY, JSON.stringify(list));
  res.json({ success: true, skus: list, waiting: found.filter((row) => row.waiting).length });
});

// GET /api/product-content/log — what has been done to product sheets, newest first.
//
// The queue answers "what is left"; this answers "what happened". Without it the
// panel can say ten sheets are owned but not which ten, and yesterday's work is
// unreachable the moment the counter moves.
//
// Ordered by updated_at, so the most recent run's sheets group naturally at the
// top. `status` filters to one kind — 'skipped' is the interesting one, since
// that is where the reasons live and where a client can see which gaps are the
// distributor's rather than ours.
//
// MUST stay above the /:sku route (Express matches in definition order).
router.get("/log", requireAuth, (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const status = ["owned", "enriched", "skipped"].includes(req.query.status)
    ? req.query.status
    : null;

  const where = status ? "WHERE c.status = @status" : "";
  const entries = db
    .prepare(
      `SELECT c.sku, c.display_name, c.status, c.skip_reason, c.updated_at, c.created_at,
              p.name AS feed_name, p.slug, p.price_cents,
              (c.source_fingerprint IS NOT p.source_fingerprint) AS drifted
         FROM product_content c
         JOIN products p ON p.sku = c.sku
         ${where}
        ORDER BY c.updated_at DESC, c.sku
        LIMIT @limit OFFSET @offset`,
    )
    .all({ limit, offset, ...(status ? { status } : {}) });

  const counts = Object.fromEntries(
    db
      .prepare("SELECT status, COUNT(*) AS n FROM product_content GROUP BY status")
      .all()
      .map((row) => [row.status, row.n]),
  );

  res.json({
    entries,
    counts,
    total: status ? counts[status] || 0 : Object.values(counts).reduce((a, b) => a + b, 0),
    limit,
    offset,
  });
});

// GET /api/product-content/:sku — everything needed to write this one sheet:
// the feed's facts, and whatever copy already exists.
router.get("/:sku", requireAuth, (req, res) => {
  const facts = feedFactsFor(req.params.sku);
  if (!facts) return res.status(404).json({ error: "Producto no encontrado" });

  const content =
    db.prepare("SELECT * FROM product_content WHERE sku = ?").get(req.params.sku) || null;

  res.json({
    sku: facts.product.sku,
    feed: {
      name: facts.product.name,
      description: facts.product.description,
      category: facts.product.category,
      gtin: facts.product.gtin,
      mpn: facts.product.mpn,
      brand: facts.product.brand,
      weight_grams: facts.product.weight_grams,
      dimensions_mm: facts.product.dimensions_mm,
      price_cents: facts.product.price_cents,
      features: facts.features,
      documents: facts.documents,
      images: facts.images,
    },
    content,
    drifted: Boolean(content) && content.source_fingerprint !== facts.product.source_fingerprint,
  });
});

// PUT /api/product-content/:sku — write our copy.
router.put("/:sku", requireAuth, (req, res) => {
  const { sku } = req.params;
  const facts = feedFactsFor(sku);
  if (!facts) return res.status(404).json({ error: "Producto no encontrado" });

  // A write only changes what it actually carries.
  //
  // Before this, every editable field was read straight off the body, so an
  // absent key and an explicit null were indistinguishable — both became null
  // and the upsert wrote it. A caller sending just a corrected body would
  // silently erase the title of a published sheet, and a caller sending just a
  // body would demote that sheet back to draft and pull it off the site. The
  // client visible symptom is a product page losing its name, with a 200 and
  // nothing in any log.
  //
  // Absent means leave alone; present-but-empty still means clear, which is how
  // a field gets deliberately reset.
  const existing = db.prepare("SELECT * FROM product_content WHERE sku = ?").get(sku);
  const given = (key) => Object.prototype.hasOwnProperty.call(req.body, key);
  const text = (key, fallback) =>
    given(key) ? String(req.body[key] ?? "").trim() || null : (fallback ?? null);

  const ALLOWED_STATUS = ["owned", "enriched", "skipped"];
  const status = ALLOWED_STATUS.includes(req.body.status)
    ? req.body.status
    : existing?.status && ALLOWED_STATUS.includes(existing.status)
      ? existing.status
      : "enriched";
  const skip_reason =
    status === "skipped"
      ? (text("skip_reason", existing?.skip_reason) || "").slice(0, 500) || null
      : null;
  const display_name = text("display_name", existing?.display_name);
  const description_md = text("description_md", existing?.description_md);
  const tier = text("tier", existing?.tier);

  if (display_name && display_name.length > MAX_DISPLAY_NAME) {
    return res.status(400).json({ error: `El título supera ${MAX_DISPLAY_NAME} caracteres` });
  }
  if (description_md && description_md.length > MAX_DESCRIPTION) {
    return res.status(400).json({ error: `El cuerpo supera ${MAX_DESCRIPTION} caracteres` });
  }

  let evidence = existing?.evidence ?? null;
  if (req.body.evidence !== undefined) {
    if (!Array.isArray(req.body.evidence)) {
      return res.status(400).json({ error: "evidence debe ser una lista de URLs" });
    }
    const urls = req.body.evidence.slice(0, MAX_EVIDENCE).map(String);
    if (urls.some((u) => !/^https?:\/\//i.test(u))) {
      return res.status(400).json({ error: "Cada evidencia debe ser una URL http(s)" });
    }
    evidence = JSON.stringify(urls);
  }

  // Identifiers are copied from the feed, never accepted from the caller.
  // They are what would let a future migration re-match this copy to the same
  // physical product, so a wrong one is worse than none — and an agent has no
  // business asserting a barcode we already know.
  const payload = {
    sku,
    display_name,
    description_md,
    status,
    tier,
    evidence,
    skip_reason,
    // Kept in step with display_name on every write, so the storefront can
    // find a sheet by the title it actually shows.
    search_text: normalizeForSearch(display_name || ""),
    gtin: facts.product.gtin,
    mpn: facts.product.mpn,
    // Snapshotted here, server-side, at the moment of writing. If the caller
    // supplied it, an agent could pin a stale value and permanently blind the
    // drift check on that sheet.
    source_fingerprint: facts.product.source_fingerprint,
  };

  if (status === "owned") {
    const blockers = ownershipBlockers(sku, payload);
    if (blockers.length > 0) {
      return res.status(422).json({
        error: "La ficha aún no cumple los requisitos para publicarse",
        blockers,
      });
    }
  }

  db.prepare(
    `INSERT INTO product_content (sku, display_name, description_md, status, tier, evidence, skip_reason, search_text, gtin, mpn, source_fingerprint)
     VALUES (@sku, @display_name, @description_md, @status, @tier, @evidence, @skip_reason, @search_text, @gtin, @mpn, @source_fingerprint)
     ON CONFLICT(sku) DO UPDATE SET
       display_name = excluded.display_name,
       description_md = excluded.description_md,
       status = excluded.status,
       tier = excluded.tier,
       evidence = excluded.evidence,
       skip_reason = excluded.skip_reason,
       search_text = excluded.search_text,
       gtin = excluded.gtin,
       mpn = excluded.mpn,
       source_fingerprint = excluded.source_fingerprint,
       updated_at = datetime('now')`,
  ).run(payload);

  // Only a published sheet changes what a visitor sees, so only that is worth
  // the cost of regenerating 15,000 pages.
  if (status === "owned") scheduleRebuild();

  res.json({
    success: true,
    status,
    ...db.prepare("SELECT * FROM product_content WHERE sku = ?").get(sku),
  });
});

// POST /api/product-content/:sku/acknowledge — "I looked, our copy still holds".
//
// Re-snapshots the fingerprint without touching a word of the copy, which is
// what takes a sheet back out of the review queue. Without this the queue is
// write-only: the first time Liderpapel edits anything the sheet is flagged
// forever, the count climbs, and the signal stops meaning anything.
//
// It is the one action that can hide a real change, so it is a deliberate
// click and never something the sync or the agent does on its own.
router.post("/:sku/acknowledge", requireAuth, (req, res) => {
  const product = db.prepare("SELECT * FROM products WHERE sku = ?").get(req.params.sku);
  if (!product) return res.status(404).json({ error: "Producto no encontrado" });

  const updated = db
    .prepare(
      `UPDATE product_content SET source_fingerprint = ?, updated_at = datetime('now')
        WHERE sku = ? AND status = 'owned'`,
    )
    .run(product.source_fingerprint, req.params.sku);

  if (updated.changes === 0) {
    return res.status(404).json({ error: "Esta ficha no tiene una versión propia publicada" });
  }
  res.json({ success: true, source_fingerprint: product.source_fingerprint });
});

// POST /api/product-content/:sku/unpublish — go back to the feed's copy.
//
// Demotes to draft rather than deleting: the copy someone wrote stays, and the
// page falls back to what Liderpapel supplies. The escape hatch for a sheet
// that turned out wrong, without throwing away the work.
router.post("/:sku/unpublish", requireAuth, (req, res) => {
  const updated = db
    .prepare(
      `UPDATE product_content SET status = 'enriched', updated_at = datetime('now')
        WHERE sku = ? AND status = 'owned'`,
    )
    .run(req.params.sku);

  if (updated.changes === 0) {
    return res.status(404).json({ error: "Esta ficha no tiene una versión propia publicada" });
  }
  scheduleRebuild();
  res.json({ success: true, status: "enriched" });
});

export default router;
