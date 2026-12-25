import { stripAccentWord } from "../content/accent-word.js";
import { Router } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import db, { getConfig } from "../db/database.js";
import { mdToPlain, buildFaqLd } from "../content/structured-data.js";
import { toSlug } from "../sync/liderpapel/parse.js";
import { isSmtpConfigured } from "../mail/mailer.js";
import { buildBusinessRules } from "../business-rules.js";
import { normalizeForSearch } from "../utils/text.js";
import { pagePath, resolveLanguages } from "../i18n/languages.js";
import { b2bPriceCents } from "./b2b.js";
import { getKnowledgeToken } from "../knowledge-token.js";

// GET /api/knowledge — everything the WhatsApp / web-chat lead bot
// (hermes-sandbox/scripts/whatsapp-lead-bot) may answer a visitor from. The
// bot says nothing that is not in this payload, so what is missing here is
// what the bot "doesn't know". Same shape as biglobster's src/knowledge.js:
// business, operational_facts, pages, products, faq, articles.
//
// Sizes matter: a catalogue client has ~14,500 products and the whole
// payload goes into one model prompt per turn. Products are therefore a
// sample (our owned sheets and in-stock items first) plus the category list,
// which is where the bot sends a visitor for anything the sample lacks.

const router = Router();

function pageUrls() {
  const { default: def } = resolveLanguages({
    siteLanguages: getConfig("site_languages") || "",
    defaultLanguage: getConfig("default_language") || "",
  });
  return {
    index: pagePath("index", def, def),
    quienes: pagePath("quienes", def, def),
    servicios: pagePath("servicios", def, def),
    contacto: pagePath("contacto", def, def),
  };
}

const MAX_PAGE_CHARS = 2000;
const MAX_ARTICLE_CHARS = 1500;
const MAX_EXCERPT_CHARS = 300;
const MAX_PRODUCT_DESC_CHARS = 500;
const MAX_PRODUCTS = 60;
const MAX_CATEGORIES = 200;
const MAX_FAQ_ITEMS = 20;

function tokensMatch(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function truncate(text, maxLength) {
  if (!text) return text;
  if (text.length > maxLength) {
    return text.slice(0, maxLength) + "…";
  }
  return text;
}

function nonEmpty(value) {
  return value !== null && value !== undefined && String(value).trim() !== "";
}

// Config keys that describe the business; secrets never appear here (the
// allow-list is the boundary, not the table).
const BUSINESS_KEYS = [
  "company_name",
  "sector",
  "legal_name",
  "whatsapp_number",
  "biz_type",
  "biz_street",
  "biz_city",
  "biz_postal_code",
  "biz_region",
  "biz_country",
  "biz_phone",
  "biz_hours",
  "biz_price_range",
  "biz_facebook",
  "biz_instagram",
];

export function buildBusiness() {
  const business = {};
  for (const key of BUSINESS_KEYS) {
    const value = getConfig(key);
    if (nonEmpty(value)) business[key] = value;
  }
  const siteUrl = process.env.SITE_URL || getConfig("site_url");
  if (nonEmpty(siteUrl)) business.site_url = String(siteUrl).replace(/\/+$/, "");
  return business;
}

// The four editable pages. `text` is what the bot reads: the body when the
// page has one (only index does), else the description — the panel stores
// quienes/servicios/contacto's prose in `page_*_desc`, and the old code
// dropped it whenever a subtitle was also set. `body` stays for callers
// that read it.
export function buildPages() {
  const pages = {};
  for (const [name, url] of Object.entries(pageUrls())) {
    const title = stripAccentWord(getConfig(`page_${name}_title`));
    const subtitle = getConfig(`page_${name}_subtitle`);
    const desc = getConfig(`page_${name}_desc`);
    const body = getConfig(`page_${name}_body`);
    if (!nonEmpty(title) && !nonEmpty(body) && !nonEmpty(desc)) continue;
    const text = mdToPlain([subtitle, body || desc].filter(nonEmpty).join("\n\n"));
    pages[name] = {
      title: title || "",
      url,
      description: subtitle || desc || "",
      body: truncate(body || "", MAX_PAGE_CHARS),
      text: truncate(text, MAX_PAGE_CHARS),
    };
  }
  return pages;
}

function publishedArticles() {
  return db
    .prepare(
      `SELECT title, slug, excerpt, content FROM articles
       WHERE status = 'published'
       ORDER BY datetime(created_at) DESC, id DESC
       LIMIT 30`
    )
    .all();
}

export function buildArticles(rows) {
  return rows.map((article) => ({
    title: article.title,
    slug: article.slug,
    url: `/blog/${article.slug}`,
    excerpt: truncate(article.excerpt || mdToPlain(article.content).slice(0, MAX_EXCERPT_CHARS), MAX_EXCERPT_CHARS),
    body: truncate(article.content, MAX_ARTICLE_CHARS),
  }));
}

// Q&A pairs from the FAQ blocks the content agents write into posts (the
// same parser that emits the FAQPage JSON-LD), deduplicated by question.
export function buildFaq(rows) {
  const seen = new Set();
  const items = [];
  for (const article of rows) {
    const ld = buildFaqLd(article.content);
    if (!ld) continue;
    for (const entry of ld.mainEntity) {
      const q = String(entry.name || "").trim();
      const key = q.toLowerCase();
      if (!q || seen.has(key)) continue;
      seen.add(key);
      items.push({ q, a: entry.acceptedAnswer.text, url: `/blog/${article.slug}` });
      if (items.length >= MAX_FAQ_ITEMS) return { es: items };
    }
  }
  return items.length ? { es: items } : {};
}

export function categoryUrl(category) {
  return `/productos/categoria/${toSlug(category)}/`;
}

// A sample, not the catalogue: owned sheets first (the copy we wrote), then
// in stock, then name. `updated_at` is useless for this — the sync rewrites
// it on every SKU every run, so "most recent" was an arbitrary 50.
function sampleProducts() {
  return db
    .prepare(
      `SELECT p.sku, p.slug, p.name, p.description, p.category, p.price_cents, p.vat_rate, p.stock_qty,
              c.display_name AS owned_name, c.description_md AS owned_description
       FROM products p
       LEFT JOIN product_content c ON c.sku = p.sku AND c.status = 'owned'
       WHERE p.active = 1 AND p.feed_active = 1
       ORDER BY (c.sku IS NOT NULL) DESC, (p.stock_qty > 0) DESC, p.name COLLATE NOCASE
       LIMIT ?`
    )
    .all(MAX_PRODUCTS);
}

export function buildProducts(rows) {
  return rows.map((p) => ({
    sku: p.sku,
    name: p.owned_name || p.name,
    description: truncate(mdToPlain(p.owned_description || p.description || ""), MAX_PRODUCT_DESC_CHARS),
    category: p.category || "",
    category_url: p.category ? categoryUrl(p.category) : null,
    price_eur: p.price_cents / 100,
    // What a business pays: the public price less the product's own VAT (21, 10
    // or 4 %), the same arithmetic as the B2B prices. The assistant quotes it
    // once the visitor says they are a company.
    price_eur_net: b2bPriceCents(p.price_cents, 0, p.vat_rate) / 100,
    vat_included: true,
    in_stock: p.stock_qty > 0,
    url: `/productos/${p.slug}`,
  }));
}

function catalogueStats() {
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM products WHERE active = 1 AND feed_active = 1`)
    .get().n;
  const categories = db
    .prepare(
      `SELECT category, COUNT(*) AS n, SUM(stock_qty > 0) AS in_stock
       FROM products
       WHERE active = 1 AND feed_active = 1 AND category IS NOT NULL AND category != ''
       GROUP BY category
       ORDER BY n DESC, category COLLATE NOCASE
       LIMIT ?`
    )
    .all(MAX_CATEGORIES)
    .map((c) => ({ name: c.category, url: categoryUrl(c.category), products: c.n, in_stock: c.in_stock }));
  return { total, categories };
}

// Every line states what the code does for this deployment, read from the
// same config the pages are built from — never a promise the site cannot keep.
export function buildOperationalFacts({ productCount, categoryCount, sampleSize, mailConfigured }) {
  const facts = [];
  facts.push(
    `El formulario de contacto está en /contacto.${mailConfigured ? " Las respuestas llegan por email." : ""}`
  );
  if (nonEmpty(getConfig("biz_hours"))) facts.push(`Horario: ${getConfig("biz_hours")}.`);
  if (nonEmpty(getConfig("biz_phone"))) facts.push(`Teléfono: ${getConfig("biz_phone")}.`);
  if (productCount > 0) {
    facts.push(
      `El catálogo online (/productos/) tiene ${productCount} productos en ${categoryCount} categorías; aquí solo aparece una muestra de ${sampleSize}, el resto se encuentra por categoría o con el buscador del catálogo.`
    );
    facts.push(
      "Los precios del catálogo son de venta al público con IVA incluido; cada producto trae también su precio sin IVA, el que se da a una empresa."
    );
    facts.push(
      "Los pedidos se hacen desde el catálogo con nombre y email (el teléfono es opcional) y quedan confirmados cuando el negocio los acepta."
    );
    facts.push(
      nonEmpty(getConfig("bank_iban"))
        ? "El pago es por transferencia bancaria: los datos se envían al confirmar el pedido."
        : "Se paga al recibir el pedido; no hay pago online por adelantado."
    );
    if (nonEmpty(getConfig("sales_shipping_text"))) facts.push(`Envíos: ${getConfig("sales_shipping_text")}`);
    if (getConfig("b2b_enabled") === "1") {
      facts.push("Hay precios para profesionales con cuenta propia en /profesionales; las cuentas las crea el negocio.");
    }
  }
  return facts;
}

export function buildKnowledge() {
  const articleRows = publishedArticles();
  const { total, categories } = catalogueStats();
  const products = buildProducts(sampleProducts());
  const businessRules = buildBusinessRules();
  const payload = {
    business: buildBusiness(),
    // Instructions the client wrote for its assistant; absent when nothing is filled.
    ...(businessRules ? { business_rules: businessRules } : {}),
    operational_facts: buildOperationalFacts({
      productCount: total,
      categoryCount: categories.length,
      sampleSize: products.length,
      mailConfigured: isSmtpConfigured(),
    }),
    pages: buildPages(),
    products,
    categories,
    // search_path: the bot queries it with the visitor's message on every
    // turn, so the model sees the real products (slug, price) for what was
    // asked instead of guessing from the sample -- it invented three pens
    // with prices and 404 links on Shoroban's first day (2026-10-15).
    catalogue: { product_count: total, sample_size: products.length, search_path: "/api/knowledge/search" },
    faq: buildFaq(articleRows),
    articles: buildArticles(articleRows),
  };
  // The etag describes the content, so it must not hash the timestamp.
  payload.etag = createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
  payload.generated_at = new Date().toISOString();
  return payload;
}

function authorize(req, res) {
  const configured = getKnowledgeToken();
  // If no token is configured, the feature is off — return 404 to keep it invisible
  if (!configured) {
    res.status(404).json({ error: "not_found" });
    return false;
  }
  const authHeader = (req.headers.authorization || "").trim();
  const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/);
  if (!tokenMatch || !tokensMatch(tokenMatch[1], configured)) {
    res.status(401).json({ error: "unauthorized" });
    return false;
  }
  return true;
}

const MAX_SEARCH_TERMS = 8;
const DEFAULT_SEARCH_LIMIT = 8;
const MAX_SEARCH_LIMIT = 20;

// A visitor writes sentences, not keywords. "necesito una pluma de buena
// calidad" must search for "pluma": the first version matched "de" and "una"
// against 20,000 products and ranked foam board and a pencil case above the
// only fountain pen (Shoroban, 2026-10-15). Spanish and English, since the
// bot answers both; chat-speak included, product words never. Two-letter
// words count since 2026-12, so function words of two letters are listed here.
const SEARCH_STOPWORDS = new Set((
  "a al algo algun alguna algunas alguno algunos ante articulo articulos aqui bien buen buena buenas bueno buenos busco buscando " +
  "calidad como con cual cuales cuanto cuanta cuantos cuantas cuesta cuestan de del desde dias donde el ella ellas ellos en entre es esa ese " +
  "eso esta estas este esto estos gracias hay hola la las le les lo los me mi mis muy necesitaria necesito nos o os otra otro para " +
  "pero por porque precio precios que quien quiero quisiera se ser si sin sobre su sus tambien tardes te teneis tengo tiene tienen " +
  "tu tus un una unas uno unos vendeis vende venden vosotros y ya yo " +
  "an and any are as at be buy can could do does for from good have hello hi how i in is it its looking me much my need of on or " +
  "please price prices quality sell some that the there this to want we what which with would you your " +
  "no ni ha he va ve da di vi fe ti oh eh ah ay ok na co ca xa eu " +
  "am by go if so up us"
).split(/\s+/));

// «HP 305 XL» returned Epson cartridges for an XP-305 first: hp and xl were
// dropped as too short, and 305 alone decided (Shoroban, 2026-12-17). A model
// typed with a space matches its joined and hyphenated forms.
// Two letters at most: "305 xl", "50 ml", "80 g" are one model or size; "caja 50 bic"
// is a quantity and a brand, and "50bic" would lose the brand.
const MODEL_TERM = /^(\d+)(\p{L}{1,2})$/u;

export function searchTerms(q) {
  // Punctuation is not part of a word: "hola," and "¿qué" are "hola" and "que".
  const tokens = normalizeForSearch(String(q || "").replace(/[^\p{L}\p{N}\s]+/gu, " "))
    .split(/\s+/)
    .filter(Boolean);
  const terms = [];
  for (let i = 0; i < tokens.length; i++) {
    // "305 xl" is one model, "hp 305" is two words: only digits plus 1-2
    // letters join, and a model term is never dropped for being short.
    if (/^\d+$/.test(tokens[i]) && /^\p{L}{1,2}$/u.test(tokens[i + 1] || "") && !SEARCH_STOPWORDS.has(tokens[i + 1])) {
      terms.push(tokens[i] + tokens[i + 1]);
      i++;
    } else if (MODEL_TERM.test(tokens[i]) || (tokens[i].length > 1 && !SEARCH_STOPWORDS.has(tokens[i]))) {
      terms.push(tokens[i]);
    }
  }
  return terms.slice(0, MAX_SEARCH_TERMS);
}

// The part of a term every inflection shares, for the LIKE that decides what
// can match: "lamparas" -> "lampara", "leds" -> "led", "lapices"/"lapiz" -> "lapi".
export function searchStem(term) {
  let stem = term;
  if (term.endsWith("ces") && term.length >= 5) stem = term.slice(0, -3);
  else if (term.endsWith("z") && term.length >= 4) stem = term.slice(0, -1);
  else if (term.endsWith("es") && term.length >= 5) stem = term.slice(0, -2);
  else if (term.endsWith("s") && term.length >= 4) stem = term.slice(0, -1);
  return stem.length < 3 ? term : stem;
}

// The whole words a term stands for: itself plus its simple plural/singular.
export function wordVariants(term) {
  const variants = [term];
  if (term.endsWith("s") && term.length >= 4) variants.push(term.slice(0, -1));
  if (term.endsWith("es") && term.length >= 5) variants.push(term.slice(0, -2));
  if (term.endsWith("ces") && term.length >= 5) variants.push(term.slice(0, -3) + "z");
  if (term.endsWith("z")) variants.push(term.slice(0, -1) + "ces");
  if (!term.endsWith("s")) variants.push(term + "s", term + "es");
  return [...new Set(variants.filter((v) => v === term || v.length >= 3))];
}

// Whole-word test for ranking, as a SQL function so ORDER BY can use it.
// Runs only on rows the LIKE already let through, never on the whole table.
const wordRegexCache = new Map();
db.function("kw_has_word", { deterministic: true }, (text, alternatives) => {
  if (!alternatives) return 0;
  let regex = wordRegexCache.get(alternatives);
  if (!regex) {
    if (wordRegexCache.size > 500) wordRegexCache.clear();
    const alts = String(alternatives)
      .split("|")
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    regex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "u");
    wordRegexCache.set(alternatives, regex);
  }
  return regex.test(normalizeForSearch(text || "")) ? 1 : 0;
});

// Same matching as the storefront's GET /api/products?q= (every word, any
// order, against the feed's text and ours), with one difference that matters
// for a chat: a visitor writes "necesito una pluma de buena calidad", and
// requiring every word kills the search. So: all words first; if nothing
// matches, any word.
//
// Found by substring of each word's stem ("leds" finds "LED"), ranked by whole
// words, plural or singular, name first, then substring hits, in stock, our
// copy — hit counts alone put a xylophone «cocodrilo» first for «sustrato
// coco» (Shoroban, 2026-12).
export function searchCatalogue(q, limit = DEFAULT_SEARCH_LIMIT) {
  const matchers = searchTerms(q).map((term) => {
    const model = MODEL_TERM.exec(term);
    if (model) {
      const spellings = [term, `${model[1]} ${model[2]}`, `${model[1]}-${model[2]}`];
      return { term, spellings, likes: spellings.map((s) => `%${s}%`), words: spellings.join("|") };
    }
    return { term, likes: [`%${searchStem(term)}%`], words: wordVariants(term).join("|") };
  });
  const terms = matchers.map((m) => m.term);
  const n = Math.min(Math.max(Number(limit) || DEFAULT_SEARCH_LIMIT, 1), MAX_SEARCH_LIMIT);
  if (!terms.length) return { terms, products: [], categories: [] };
  const params = {};
  matchers.forEach((m, i) => {
    m.likes.forEach((like, j) => {
      params[`t${i}_${j}`] = like;
    });
    params[`w${i}`] = m.words;
  });
  const likes = (i, col) => matchers[i].likes.map((_, j) => `${col} LIKE @t${i}_${j}`).join(" OR ");
  const hit = (i) => `(${likes(i, "p.search_text")} OR ${likes(i, "c.search_text")})`;
  // A word in the product's name (ours or the feed's) is the product; a word
  // in its description is a mention. Name hits rank first.
  const nameHit = (i) => `(${likes(i, "lower(p.name)")} OR ${likes(i, "lower(coalesce(c.display_name, ''))")})`;
  // Whole words first: a substring hit is recall, a whole-word hit is relevance.
  const wordHit = (i) => `(kw_has_word(p.search_text, @w${i}) OR kw_has_word(c.search_text, @w${i}))`;
  const nameWordHit = (i) => `(kw_has_word(p.name, @w${i}) OR kw_has_word(c.display_name, @w${i}))`;
  const score = terms.map((_, i) => `(${hit(i)})`).join(" + ");
  const nameScore = terms.map((_, i) => `(${nameHit(i)})`).join(" + ");
  const wordScore = terms.map((_, i) => `(${wordHit(i)})`).join(" + ");
  const nameWordScore = terms.map((_, i) => `(${nameWordHit(i)})`).join(" + ");
  const select = `SELECT p.sku, p.slug, p.name, p.description, p.category, p.price_cents, p.vat_rate, p.stock_qty,
                         c.display_name AS owned_name, c.description_md AS owned_description,
                         (${score}) AS hits, (${nameScore}) AS name_hits,
                         (${wordScore}) AS word_hits, (${nameWordScore}) AS name_word_hits
                    FROM products p
                    LEFT JOIN product_content c ON c.sku = p.sku AND c.status = 'owned'
                   WHERE p.active = 1 AND p.feed_active = 1`;
  const order = `ORDER BY word_hits DESC, name_word_hits DESC, name_hits DESC, hits DESC, (p.stock_qty > 0) DESC, (c.sku IS NOT NULL) DESC, p.name COLLATE NOCASE LIMIT @limit`;
  params.limit = n;
  let rows = db.prepare(`${select} AND ${terms.map((_, i) => hit(i)).join(" AND ")} ${order}`).all(params);
  if (!rows.length && terms.length > 1) {
    rows = db.prepare(`${select} AND (${terms.map((_, i) => hit(i)).join(" OR ")}) ${order}`).all(params);
  }
  // Categories are few (hundreds at most) and stored with accents, so group them in
  // SQL and match in JS with the same normalisation as the terms. SQLite's lower()
  // folds ASCII only: "Lámparas" never matched "%lampara%".
  const categoryMatchers = matchers.map((m) => {
    if (m.spellings) return (name) => m.spellings.some((s) => name.includes(s));
    const stem = searchStem(m.term);
    // A two-letter word must be a whole word here: "hp" is not inside a brand.
    if (stem.length < 3) {
      const regex = new RegExp(`(?<![\\p{L}\\p{N}])${stem}(?![\\p{L}\\p{N}])`, "u");
      return (name) => regex.test(name);
    }
    return (name) => name.includes(stem);
  });
  const categoryRows = db
    .prepare(
      `SELECT category, COUNT(*) AS n FROM products
        WHERE active = 1 AND feed_active = 1 AND category != ''
        GROUP BY category ORDER BY n DESC`
    )
    .all()
    .filter((c) => {
      const name = normalizeForSearch(c.category);
      return categoryMatchers.some((matches) => matches(name));
    })
    .slice(0, 5);
  return {
    terms,
    products: buildProducts(rows),
    categories: categoryRows.map((c) => ({ name: c.category, url: categoryUrl(c.category), products: c.n })),
  };
}

router.get("/", (req, res) => {
  if (!authorize(req, res)) return;
  res.json(buildKnowledge());
});

// GET /api/knowledge/search?q=...&limit=8 — the bot's per-turn catalogue lookup.
router.get("/search", (req, res) => {
  if (!authorize(req, res)) return;
  const q = typeof req.query.q === "string" ? req.query.q.slice(0, 300) : "";
  res.json({ query: q, ...searchCatalogue(q, req.query.limit) });
});

export default router;
