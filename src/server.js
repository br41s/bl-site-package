import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import db, { getConfig, DB_PATH } from "./db/database.js";
import { getChatWidgetSettings } from "./chat-widget.js";
import { buildCsp } from "./csp.js";
import { buildOnStartup, stopBuild } from "./build/rebuild.js";
import { UPLOADS_DIR as uploadsDir } from "./media/uploads-dir.js";
import authRouter from "./api/auth.js";
import chatRouter from "./api/chat.js";
import blogRouter from "./api/blog.js";
import contactRouter from "./api/contact.js";
import setupRouter from "./api/setup.js";
import siteRouter from "./api/site.js";
import productsRouter from "./api/products.js";
import productContentRouter from "./api/product-content.js";
import redirectsRouter, { findLiveRedirect, resolvesOnDisk } from "./api/redirects.js";
import noticesRouter from "./api/notices.js";
import { legacyUrlHandler } from "./legacy-urls.js";
import { cleanUrlHandler } from "./clean-urls.js";
import { discontinuedProductHandler, emptyListingHandler } from "./discontinued-products.js";
import reservationsRouter from "./api/reservations.js";
import addressRouter from "./api/address.js";
import moneiRouter from "./api/monei.js";
import b2bRouter from "./api/b2b.js";
import pricingRouter from "./api/pricing.js";
import syncRouter from "./api/sync.js";
import knowledgeRouter from "./api/knowledge.js";
import conversationsRouter from "./api/conversations.js";
import agentRouter from "./api/agent.js";
import { startLiderpapelScheduler } from "./sync/liderpapel/scheduler.js";
import { startUploadsCleanupScheduler } from "./media/cleanup-uploads.js";
import { startRetentionScheduler } from "./privacy/retention.js";
import { apiErrorHandler } from "./middleware/async-handler.js";
import { mountSiteAccess } from "./middleware/site-access.js";
import { notFoundHandler } from "./not-found.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

// req.ip is only the peer nearest the visitor if Express knows how many
// reverse-proxy hops to peel off X-Forwarded-For. Off by default: trusting the
// wrong hop count lets a client spoof that header and dodge rate limits, and
// the hop count differs per deploy target (Coolify's Traefik vs. a
// Plesk/Passenger host). Set TRUST_PROXY_HOPS once confirmed for a given
// deployment. Coolify is a single hop, so TRUST_PROXY_HOPS=1 there, Cloudflare
// or not: clientIp() in src/middleware/client-ip.js looks behind a Cloudflare
// edge, and counting Cloudflare as a second hop would make req.ip forgeable on
// any direct request to the origin.
if (process.env.TRUST_PROXY_HOPS) {
  app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS));
}

// No CORS middleware on purpose: site, panel and every /api consumer are
// served from this same origin, so cross-origin API access stays blocked.
//
// The image-upload route carries a base64 image in its JSON body, well over the
// default 100kb. A route-scoped parser with a higher limit runs first; once it
// sets req._body the global parser below no-ops for this path, so every other
// route keeps the tight default limit (smaller JSON-bomb surface).
app.use("/api/site/upload-image", express.json({ limit: "15mb" }));
// MONEI signs the exact bytes of its callback, so it needs the raw body: it must
// be mounted before the global JSON parser, which would consume the stream and
// leave nothing to verify the signature against.
app.use("/api/monei", moneiRouter);
app.use(express.json());

// En subdominios de staging (STAGING=true en las variables de entorno),
// evita que buscadores indexen el contenido sin necesitar autenticación.
if (process.env.STAGING === "true") {
  app.use((req, res, next) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });
}

app.use((req, res, next) => {
  // Built per request from config: the chat widget's origin is a per-deploy
  // setting (panel -> Integraciones), and the header has to match it.
  res.setHeader("Content-Security-Policy", buildCsp({ chatWidgetUrl: getChatWidgetSettings().baseUrl }));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

// Opt-in HTTP Basic Auth for the public site (SITE_ACCESS_USER + SITE_ACCESS_PASSWORD);
// /api/* and the panel keep their own login. Off when unset:
// see src/middleware/site-access.js.
mountSiteAccess(app);

// Belt-and-suspenders: nothing under /data is ever served over HTTP, even if a
// future static mount or a symlink would otherwise expose it. 404 (not 403) so
// we don't confirm the path exists. Registered before any static handler so it
// always wins. (Uploads are served at /uploads, not /data, so this is safe.)
app.use("/data", (req, res) => res.status(404).end());

app.use("/uploads", express.static(uploadsDir));

// API routes
app.use("/api/auth", authRouter);
app.use("/api/chat", chatRouter);
app.use("/api/blog", blogRouter);
app.use("/api/contact", contactRouter);
app.use("/api/setup", setupRouter);
app.use("/api/site/notices", noticesRouter);
app.use("/api/site", siteRouter);
app.use("/api/products", productsRouter);
app.use("/api/product-content", productContentRouter);
app.use("/api/redirects", redirectsRouter);
app.use("/api/reservations", reservationsRouter);
app.use("/api/address", addressRouter);
app.use("/api/b2b", b2bRouter);
app.use("/api/pricing", pricingRouter);
app.use("/api/sync", syncRouter);
app.use("/api/knowledge", knowledgeRouter);
app.use("/api/conversations", conversationsRouter);
app.use("/api/agent", agentRouter);

// Panel & Setup
app.get("/setup", (req, res) =>
  res.sendFile(join(__dirname, "../web/setup.html")),
);
app.get("/panel", (req, res) => {
  const configured = !!(
    process.env.PANEL_PASSWORD || getConfig("panel_password")
  );
  if (!configured) return res.redirect("/setup");
  res.sendFile(join(__dirname, "../web/panel.html"));
});

// Same-site 301s (src/api/redirects.js) — checked on every request, before
// the static mount, so a path an agent has confirmed dead and redirected
// never reaches the 404 handler. Only 'live' rows apply; a 'pending'
// proposal stays invisible to visitors until it is explicitly published.
app.use((req, res, next) => {
  const hit = findLiveRedirect(req.path);
  if (hit) return res.redirect(301, hit.new_path);
  next();
});

// URLs of the distributor's old white-label shop that Google still has
// indexed (src/legacy-urls.js): redirected by shape, not one row per URL.
const soldSlugBySku = db.prepare(
  "SELECT slug FROM products WHERE sku = ? AND active = 1 AND feed_active = 1",
);
app.use(
  legacyUrlHandler({
    findSoldSlug: (sku) => soldSlugBySku.get(sku)?.slug,
    categoryExists: (slug) => resolvesOnDisk(`/productos/categoria/${slug}`),
  }),
);

// A built page has one address: its .html twin 301s to the clean one that the
// canonical and the sitemap already use (src/clean-urls.js).
app.use(cleanUrlHandler());

// The not-found page is built with the site (site/404.njk → _site/404.html),
// so it follows site_style; web/404.html stands in until a first build exists.
// Its own URLs answer 404 as well: left to the static mount below they would
// be a 200, at /404.html and, through `extensions`, at /404.
const notFound = notFoundHandler({
  siteDir: join(__dirname, "../_site"),
  webDir: join(__dirname, "../web"),
});
app.get(/^\/(?:[a-z]{2}\/)?404(?:\.html)?$/, notFound);

// Public site pages — Eleventy-built static HTML (site/ -> _site/), rebuilt
// on every content write (see src/build/rebuild.js). `extensions: ["html"]`
// keeps clean URLs (/servicios, /blog/:slug) without redirects.
app.use(
  express.static(join(__dirname, "../_site"), { extensions: ["html"] }),
);

// Panel/setup assets (panel.js, setup.js, style-panel.css, etc.)
app.use(express.static(join(__dirname, "../web")));

// Mounted after both static mounts, so it only runs when no built page exists:
// a product that left the feed or was hidden still has a row, and its URL should
// not be a 404 (src/discontinued-products.js).
const categoryBySlug = db.prepare("SELECT category FROM products WHERE slug = ?");
app.use(
  discontinuedProductHandler({
    findCategory: (slug) => {
      const row = categoryBySlug.get(slug);
      return row ? row.category || "" : undefined;
    },
    categoryBuilt: (slug) => resolvesOnDisk(`/productos/categoria/${slug}`),
  }),
);

// Same place, same reason: a brand or category page is built only while it has
// a product, so the URL of one that emptied stops answering (see
// src/discontinued-products.js).
const brandNames = db.prepare(
  "SELECT DISTINCT brand AS name FROM products WHERE brand IS NOT NULL AND brand != ''",
);
const categoryNames = db.prepare(
  "SELECT DISTINCT category AS name FROM products WHERE category IS NOT NULL AND category != ''",
);
app.use(
  emptyListingHandler({
    findNames: (kind) =>
      (kind === "marca" ? brandNames : categoryNames).all().map((row) => row.name),
  }),
);

// 404 (src/not-found.js)
app.use(notFound);

// Last, so it sees every error a route passes on — a sync throw, or a
// rejection forwarded by asyncHandler. Without it Express answers with an
// HTML page the panel and cart cannot read.
app.use(apiErrorHandler);

// A stop signal must take the build child with it (see stopBuild). Without
// a handler Node exits on SIGTERM without running anything — and as PID 1 in
// the container it ignores SIGTERM outright until the runtime sends SIGKILL.
for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130]]) {
  process.on(signal, () => {
    stopBuild();
    process.exit(code);
  });
}

await buildOnStartup();
startLiderpapelScheduler();
startUploadsCleanupScheduler();
startRetentionScheduler();

app.listen(PORT, () => {
  console.log(`🦞 bl-site-package running on port ${PORT}`);
  console.log(`   Panel: http://localhost:${PORT}/panel`);
  console.log(`   Setup: http://localhost:${PORT}/setup`);
  console.log(`   DB:    ${DB_PATH} (keep OUTSIDE the web document root — see RELEASE.md)`);
});

export default app;
