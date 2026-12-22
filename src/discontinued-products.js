import { toSlug } from "./sync/liderpapel/parse.js";

// A product that drops out of the distributor's feed, or is hidden in the panel,
// stops being built, and its URL — already indexed — starts answering 404.
// Search Console counts those as errors, and products from the GC2-GC5 blocks
// vanish and come back between syncs, so Google crawled them while absent. When
// the product row still exists its category page is the useful answer; 302, not
// 301, because the product may come back and its own URL should win again.
const PRODUCT_PAGE = /^\/productos\/(\d+-[a-z0-9-]+?)(?:\.html)?$/;
// With the trailing slash: the static mount answers a directory without one
// with a second 301, so a bare `/productos` made every redirect two hops.
const SHOP = "/productos/";

// `findCategory(slug)` → the product's category, or undefined when there is no
// such row. `categoryBuilt(slug)` → whether /productos/categoria/<slug> is built.
export function discontinuedProductHandler({ findCategory, categoryBuilt }) {
  return function discontinuedProducts(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const product = req.path.match(PRODUCT_PAGE);
    if (!product) return next();
    const category = findCategory(product[1]);
    if (category === undefined) return next();
    const slug = category && toSlug(category);
    const target = slug && categoryBuilt(slug) ? `${SHOP}categoria/${slug}/` : SHOP;
    res.redirect(302, target);
  };
}

// Listing pages are built only while they have a product, so their indexed URLs
// start answering 404 when they empty, which Search Console reports as an error.
// The shop is the useful answer; 302, not 301, because the page may return and
// should win again. Two kinds go there whatever the slug: a numbered shop page
// (site/productos.njk, 60 products each) past the end of a smaller catalogue,
// and a brand page, because the feed renames brands and overwrites the old name
// (Sprintjet became Evolution), so nothing in the database can recognise it.
const GONE_PAGE = /^\/productos\/(?:\d+|marca\/[a-z0-9-]+)(?:\/(?:index\.html)?)?$/;
// A category goes there only if some product row (hidden, or dropped for one
// sync) still carries it.
const EMPTY_CATEGORY = /^\/productos\/categoria\/([a-z0-9-]+)(?:\/(?:index\.html)?)?$/;

// `findCategoryNames()` → the raw category names of every product row.
export function emptyListingHandler({ findCategoryNames, ttlMs = 60_000, now = Date.now }) {
  // Reading and slugging every name takes ~15 ms on a 20,000-product catalogue,
  // synchronously, and anyone can request made-up slugs: keep the set a minute.
  let cache;
  function categorySlugs() {
    if (cache && now() < cache.until) return cache.slugs;
    // The names are raw (with accents and capitals), the URL is a slug.
    const slugs = new Set(findCategoryNames().map((name) => toSlug(name)));
    cache = { slugs, until: now() + ttlMs };
    return slugs;
  }
  return function emptyListing(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (GONE_PAGE.test(req.path)) return res.redirect(302, SHOP);
    const category = req.path.match(EMPTY_CATEGORY);
    if (!category || !categorySlugs().has(category[1])) return next();
    res.redirect(302, SHOP);
  };
}
