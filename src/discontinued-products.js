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

// A brand or category page is built only while it has at least one active
// product (site/_data/productBrandGroups.js). When the last one leaves the feed
// the page stops being built and its indexed URL — already crawled — starts
// answering 404, which Search Console reports as an error. If any product row
// still carries that brand or category (hidden, or dropped for one sync) the
// shop is the useful answer; 302, not 301, because the products may return and
// the page should win again.
const EMPTY_LISTING = /^\/productos\/(marca|categoria)\/([a-z0-9-]+)(?:\/(?:index\.html)?)?$/;
// The shop's numbered pages (site/productos.njk, 60 products each) shrink with
// the catalogue too: /productos/343/ exists after one sync and not the next.
const SHOP_PAGE_N = /^\/productos\/\d+(?:\/(?:index\.html)?)?$/;

// `findNames(kind)` → the raw brand names when kind is "marca", the raw
// category names when it is "categoria".
export function emptyListingHandler({ findNames, ttlMs = 60_000, now = Date.now }) {
  // Reading and slugging every name takes ~15 ms on a 20,000-product catalogue,
  // synchronously, and anyone can request made-up slugs: keep each set a minute.
  const cache = new Map();
  function slugsOf(kind) {
    const hit = cache.get(kind);
    if (hit && now() < hit.until) return hit.slugs;
    // The names are raw (with accents and capitals), the URL is a slug.
    const slugs = new Set(findNames(kind).map((name) => toSlug(name)));
    cache.set(kind, { slugs, until: now() + ttlMs });
    return slugs;
  }
  return function emptyListing(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (SHOP_PAGE_N.test(req.path)) return res.redirect(302, SHOP);
    const listing = req.path.match(EMPTY_LISTING);
    if (!listing) return next();
    const [, kind, slug] = listing;
    if (!slugsOf(kind).has(slug)) return next();
    res.redirect(302, SHOP);
  };
}
