# bl-site-package — Claude Code Instructions

Deployable web package sold to SMB clients: public site, management panel, blog, message
inbox, and an AI marketing agent. One deploy per customer, configured through a
`/setup` wizard rather than by editing code. Repo: `br41s/bl-site-package`.

Extends the workspace `CLAUDE.md`. Rules here are project-specific only.

**This ships to paying customers.** A broken build is a client's site down.

## Stack

Eleventy static build (`eleventy.config.mjs`) plus a plain Node server (`src/server.js`).
Data in `data/`. Built from the `Dockerfile`; `passenger-startup.cjs` exists
for Passenger-based hosts.

- `npm run build` — Eleventy, `site/` → `_site/`
- `npm start` / `npm run dev` — Node server (`--watch` on dev)

**Rebuilds run in a child process, never in the server's.** `src/build/rebuild.js` spawns
`src/build/eleventy-child.js` (the same programmatic Eleventy call `npm run build` makes).
A catalogue client's site is ~14,500 pages; built in-process that was ~30s per publish
during which the event loop answered no request at all, and the Product Sheet Writer's
read right after each publish timed out 10-23 times a day. `src/build/rebuild.test.js`
runs a real build and fails if a request is not served while it is in flight.

**The rate limiter keys on `clientIp(req)`, never `req.ip`** (`src/middleware/client-ip.js`).
`req.ip` comes from `TRUST_PROXY_HOPS`; when that peer is in Cloudflare's published ranges it is
an edge shared by many visitors, so the key is `CF-Connecting-IP` (IPv6: its /64). The header
is believed only then, so a direct request cannot fake it and a deploy off Cloudflare (Plesk,
with or without `TRUST_PROXY_HOPS`) behaves exactly as `req.ip` does. Cloudflare is not a hop:
counting it makes `req.ip` forgeable on a direct request to the origin. A request with `CF-Worker` keeps
plain `req.ip`: a Cloudflare Worker sends from Cloudflare's addresses and can write its own
`CF-Connecting-IP`, even at a client host off Cloudflare. Refresh the ranges from
cloudflare.com/ips if Cloudflare adds one.

**Every async route goes through `asyncHandler`** (`src/middleware/async-handler.js`).
Express 4 does not catch a rejected promise, and Node 22 exits on an unhandled rejection:
one throw in an unwrapped async route takes the client's site down. `apiErrorHandler`,
mounted last in `server.js`, turns what reaches it into a JSON 500.
`src/middleware/async-handler.test.js` fails if an unwrapped `async (req` handler appears.

**`_site` is a symlink, and every build writes its own fresh directory**
(`_site.<pid>.<startedAt>`); only on exit 0 is `_site` repointed (an atomic rename). Eleventy
writes files in place, so a visitor served out of the directory being rebuilt could get a
half-written page. It used to be two fixed slots (`_site.a` / `_site.b`), and on 2026-12-12
two Passenger processes alive at once picked the same one: shoroban.com served a half-built
site, every page 404. Old directories are deleted after each build, asynchronously, and never
one whose process is alive and whose build is younger than the watchdog (`staleBuildDirs`).
`eleventy.config.mjs` therefore sets no `dir.output`: a value there overrides the directory
the child asks for.

## Content — same rule as biglobster

**`site/` is the source of truth. `_site/` is build output — never edit it.**

The layout owns all chrome (nav, footer, head, meta). Content files carry body HTML only.
Anything generated from a collection — blog index, sitemap, feed — is rebuilt on every
build, so hand edits are silently overwritten.

The homepage's "Últimas publicaciones" section (`site/index.njk`) renders the 3 newest
posts from the `articles` data provider. Its cards **mirror the markup in `site/blog.njk`
on purpose** — restyle blog cards and you must change both, or the two surfaces drift.
It needs no config key: `articles` is empty for a client with no published posts, so the
section hides itself. Card titles there are `h3` (the section owns the `h2`), which is why
`.site-post-card h2` rules in `web/style.css` also match `h3`.

**Nothing under `site/` is inert — Eleventy executes it.** `eleventy.config.mjs` sets
`dir.data = "_data"`, so every `.js` there is imported as a data provider on every build.
A test file placed in `site/_data/` therefore runs on every build: `node:test` executes a
suite the moment it is imported, so its fixtures and teardown hit whatever database the
build is pointed at. That happened — one `npx eleventy` took a 14,487-product catalogue
down to a single row, with every endpoint still answering 200. Tests for `site/_data/*`
live in `src/` and import across; `src/build/no-tests-in-site.test.js` fails if one ever
appears under `site/` again.

**Tables in customer content get a scroll wrapper at build time.**
`lib/table-scroll.mjs` wraps every `<table>` in
`<div class="table-scroll" role="region" tabindex="0">`. A table cannot shrink below its
min-content — the widest cell is a hard floor and `width:100%` is a wish, not a limit — so
a wide table in an article body used to push the whole document sideways on a phone
(measured: 620px wide on a 375px viewport). It matters here more than on the flagship,
because article and page bodies are arbitrary HTML out of the database
(`{{ post.contentHtml | safe }}`), written by the customer's panel or agent: there is no
source file anyone could fix by hand, so the build is the only point that HTML passes
through. The bug is invisible on desktop, where the min-content floor is never reached.

- The file is a **byte-for-byte copy of biglobster's** on purpose, so the two cannot
  drift. Fix one, copy it across verbatim. The policy difference lives in the CSS.
- The CSS is scoped to `.site-page-body` / `.site-post-body`, where customer HTML lives.
  The transform also wraps `.cart-table` and `.product-specs` (package markup, narrow by
  design), but those wrappers get no styles and stay **inert** — no overflow, no margin,
  zero height — so the empty cart's `hidden` and `cart.js`'s `getElementById` keep
  working. If you ever style `.table-scroll` unscoped, you break the empty cart.
- **`1rem` is 16px in this repo**, unlike biglobster's 62.5% root, and the fade cover uses
  `--bg`, not `--bg-base`. Neither is interchangeable between the two stylesheets.

**Images in article bodies: `/uploads/` or the site's own catalogue photos, nothing
else.** `formatContent` (`src/content/format-content.js`, the XSS boundary for all
customer content) keeps an `<img>` only if its src is an uploaded file, or, for blog
posts only, an `https://` URL that is **exactly** one of the catalogue's image URLs
(`products.image_url` + `product_images.url`, passed as a Set by `site/_data/articles.js`).
That is how the Product Guide agent shows the photos of the products it compares: the
same hotlinked images the product pages use, already allowed by CSP and disclosed on
`/privacidad` and `/cookies`. They cannot be copied into `/uploads` instead: the
distributor's CDN (Akamai) answers 403 to any fetch that is not a real browser. Pages,
the panel preview and sites without a catalogue pass no set and keep `/uploads/` only.

**Catalogue links in posts are rewritten at build time** (`src/content/guide-buttons.js`,
applied in `site/_data/articles.js` after `formatContent`, which allows exactly one class
on links: `guide-buy`):

- `<a href="/productos/SLUG" class="guide-buy">` is the Product Guide agent's buy button.
  The agent never writes a price; the build writes «Comprar · 69,95 €» from the catalogue
  as of the last sync (the sync always ends in a rebuild), or «Agotado · ver
  alternativas» to the product's category when it is out of stock or no longer sold. The
  price is retail with VAT as plain text, deliberately not a `.product-price`: `cart.js`
  would rewrite it for a trade account inside a button with no VAT note.
- `guide-buy` on a link that is not one of this site's product pages loses the class, so
  the button can only ever lead to the shop.
- Any other link to a product no longer sold (its page is not built) goes to its category,
  and so does the post's CTA button, so old posts do not pile up 404s.
- A guide is a post whose `cta_url` is a product page (`src/content/guide-links.js`).
  Product pages list the guides that link them («Aparece en estas guías») and category
  pages the guides whose recommended product is theirs.
- **On a desktop column each product block is two columns, by CSS alone**
  (`web/style.css`, `@media (min-width: 769px)`): the photo paragraph and the button
  paragraph float left at 320px and «Lo mejor» / «A tener en cuenta» flow beside them.
  The body has no wrapper per product, so the rule hangs off the shape the hermes
  prompt writes: `<p><a><img></a></p>` immediately followed by `<p><a class="guide-buy">`.
  Change that order in the prompt and the layout silently falls back to stacked.

## Site styles (`site_style`)

Five layouts, one content model. `DESIGN.md` is the spec and the reference (§2, §11).

`.reveal` never hides anything inside `<main>`: a CSS guard in `web/style.css` keeps it
visible. `<main>` is the hero or the whole page, so it holds the LCP element. Only the home
sections after the hero animate (biglobster.top, 2026-11-17: hidden heroes meant a 5 s mobile
LCP).

- `calida` — the designed look: Fraunces + Nunito, cream ground, surfaces tinted with
  the accent, 24 px radii, blob hero. The setup wizard's default on a new install.
- `editorial`, `studio`, `despacho` — chosen in the wizard or the panel; each has its own
  nav, footer and home partials and sheet (DESIGN.md §11).
- `""` / `clasico` — the original look. Existing deploys have no value stored and keep
  it until the admin switches in panel → Mi sitio → Apariencia → Estilo, so a release
  never changes a live site's look.

How it is wired, and what must stay true:

- **One registry:** `LAYOUTS` in `src/content/layouts.js` (label, default accent, the two
  radii `radius_style` maps to, the sheets to link). The `site_style` validator, the
  wizard and the panel read it; an unknown value renders Clásico. `site.layout`,
  `site.layoutInfo`, `site.shaped` (every layout but Clásico: gates the §5.8 transforms
  below) and `site.calida` come from `src/i18n/build-site.js`.
- `base.njk` sets `data-style` on `<html>`, links the layout's sheets and includes
  `nav-<layout>.njk` / `footer-<layout>.njk`; `index.njk` includes `home-<layout>.njk`.
  Every rule of a layout is scoped to `[data-style="<layout>"]`; dark tokens need the
  double attribute `[data-style="<layout>"][data-theme="dark"]`, or style.css's own dark
  block (same specificity, earlier) loses to the light tokens. The accent and radius a
  client picked still win: base.njk writes them inline after the sheets.
- Each layout has its own nav, footer and home partials; the Clásico markup in
  `base.njk` and `index.njk` is untouched. Each has a build test
  (`src/build/layout-<id>.test.js`; Cálida's is `calida-sections.test.js`), which is what
  covers the four a single canary instance cannot run at once (RELEASE.md). Two mirrors to keep: the hero game block in
  `home-calida.njk` mirrors `index.njk`'s (hero-game.js finds it by class), and the post
  cards mirror `blog.njk`'s. The nav partial keeps the original ids and classes
  (`#theme-toggle`, `#cart-count-badge`, `.cart-icon-link`, `.site-nav-links`) because
  `site.js` and `cart.js` own them.
- Nothing renders without its data: the hero chip from `sector` + `biz_city`, the phone
  card from `biz_phone`, the hours chip from `biz_hours` (40 characters or fewer), the
  highlights from `page_index_highlights` (three lines at most), the services band and
  the about block from their pages' titles. Catalogue pages change by tokens only; ids
  and classes stay.
- `*word*` in a page title is the accent word (`src/content/accent-word.js`): headings
  render it through the `accentWord` filter, which escapes the rest; `<title>`, Open
  Graph and `/api/knowledge` go through `plainTitle` / `stripAccentWord`. Never render a
  title raw again.
- Fonts are self-hosted (`web/fonts/`, OFL notices beside them), so the legal pages
  needed no change; the style adds no storage key and no third-party request.
- **Page bodies are reshaped at build time, in Cálida only** (DESIGN.md §5.8, slice
  2). `site/_data/site.js` runs two transforms over the *sanitized* HTML — never the
  Markdown, so `formatContent` stays the one XSS boundary — and only when
  `site.calida`: `src/content/faq-accordion.js` turns the FAQ block `buildFaqLd`
  reads (`## Preguntas frecuentes`, `## Häufige Fragen` or `## Frequently asked
  questions` + `###` questions, two or more answered; `FAQ_HEADING_TEXT`) into
  `<details class="c-faq">`, and `base.njk` emits the page's FAQPage JSON-LD from
  `site.page_faq_ld[navActive]`; then `src/content/content-cards.js` turns every
  other `###` block of Servicios and Quiénes somos into a card
  (`site.page_servicios_cards` / `page_quienes_cards`, rendered by
  `content-sections-calida.njk` and `card-calida.njk`; the home teaser shows the
  first three). FAQ first, so its questions are never cards. `details` and
  `summary` are written by the transform with fixed attributes; an author's
  `<details>` is still stripped. In Clásico none of it runs and `page_*_desc_html`
  is byte-identical: `src/build/calida-sections.test.js` builds both styles from
  one database and checks.
- **The 404 page is built with the site** (`site/404.njk` → `_site/404.html`, out of
  collections so the sitemap never lists it) and `src/not-found.js` sends it with a
  404 — as the catch-all and for `GET /404` and `/404.html`, which `express.static`
  would otherwise answer with a 200. `web/404.html` is the fallback until a first
  build exists; `web/404.css` is the page's own sheet, linked through `base.njk`'s
  `pageStylesheet` front-matter key, so `style.css` did not change.

## Languages (`site_languages`, `default_language`)

Opt-in: es, de, en, fr (French since 1.50.0). **A deploy with neither key set is the single-language Spanish site
of before, byte for byte** — `src/build/single-language-snapshot.test.js` builds a
Shoroban-shaped fixture (`src/build/fixtures/shoroban-like.js`, invented data) and
compares every page with a snapshot taken on main. A change that moves one of those
pages fails `npm test`; regenerate with `UPDATE_SNAPSHOT=1` only when the change is
meant to, and say so in the PR. Only the footer year and the sitemap's line order are
normalised (Eleventy orders `collections.all` by each source file's creation time, which
differs between checkouts of the same commit).

- **URLs.** The default language lives at the root with today's slugs; the others under
  `/<code>/` with translated slugs (`PAGE_SLUGS` in `src/i18n/languages.js`: `/de/ueber-uns`,
  `/en/about-us`…). Only `/setup` writes `default_language`; changing it later would move
  every URL, so the panel cannot.
- **Storage.** The plain config keys are the default language. Translations live in
  `config_i18n (key, lang, value)`, only for `TRANSLATABLE_CONFIG_KEYS`
  (`src/db/database.js`); `POST /api/site/texts` with `lang` writes there and refuses any
  other key. Posts carry `articles.lang` (NULL = default) and `translation_of` (the
  original's id; one post per language per group, 409 otherwise).
- **Nothing untranslated gets a URL.** A non-default language is built only once its
  home title is translated; Quiénes somos / Servicios / Contacto only once their own
  title is; a post only in its own language. No fallback to the default text, so a page
  never mixes languages and hreflang never points at a page that does not exist.
- **Per-page `site`.** Localized templates paginate over `i18n.pages.<key>` (with
  `addAllPagesToCollections: true`, or their other languages drop out of the sitemap)
  and an `eleventyComputed` `site` in their `.11tydata.js` swaps in
  `sites[<lang>]` (`site/_data/sites.js`). The global `site` stays the default language,
  which is what catalogue, cart and B2B pages read.
- **Head and sitemap.** `<html lang>`, a canonical per language, reciprocal `hreflang`
  plus `x-default` (the default language), and a `<url>` per language with its
  alternates; all of it only when more than one language is live.
- **The agents write every language; the site translates.** `translateArticleGroup`
  (`src/api/blog.js`, `POST /api/blog/posts/:id/translate`, `refresh: true` rewrites the
  existing translations with a revision each) and `translateConfigTexts` (`src/api/site.js`,
  `POST /api/site/texts/translate`, prose keys only: `TRANSLATABLE_TEXT_KEYS`) make one
  OpenRouter call per extra language, **in parallel**, through `translateFields`
  (`src/content/translate.js`), on the agent's key and model (`src/ai/agent-config.js`).
  A translation copies the original's status, CTA URL, image and badges and is linked with
  `translation_of`; a language that fails writes nothing and comes back in `failed`, so the
  caller can say which one is missing. The re-check and the INSERT run with no await between
  them, which is what keeps two concurrent calls to one row per language. The panel agent
  (`src/api/chat.js`) calls both after its own write and names failed languages in its reply;
  Hermes' `bl_site_publish` calls the endpoints after `create_blog_post` / `update_page_text`,
  and after `update_blog_post` only for the content-updater (link fixes and infographic SVGs
  stay on the original). A single-language site makes no extra call. `/uso-de-ia` (all four
  languages) says pages and posts are machine-translated, only when 2+ languages are live. Links to the fixed pages
  in any body, and a post's CTA button (`localizePath`, also when stored as an absolute URL on the site's own host, as Site Launch does), are rewritten at build time to the body's own language (`src/i18n/localize-links.js`:
  `/contacto` in a German-default site's text becomes `/kontakt`, in an English translation
  `/en/contact`, or the default language's page when that one is not built; bl-prueba-smart2,
  2026-12-21), and a failed translation carries OpenRouter's own reason in `failed[].detail`.
  Product links still go to the Spanish catalogue.
- **The blog API says where each post lives.** `GET /api/blog/posts` and `/posts/:slug`
  return `url`: the public path (`/blog/<slug>` in the default language, `/<lang>/blog/<slug>`
  in the others), or `null` when no page is built (a draft, or a language not live yet).
  It comes from `blogPostPath` (`src/i18n/languages.js`), the same function
  `site/_data/articles.js` builds with, and `src/api/blog-post-url.test.js` checks the two
  agree. Never rebuild a post URL from its slug outside this: Hermes' health check did,
  probed `/blog/<slug>` for every translation and reported all 8 on the reference instance
  as publish drift (2026-12-09).
- **The FAQ heading is per language.** `FAQ_HEADING_TEXT` (`src/content/structured-data.js`)
  matches «Preguntas frecuentes», «Häufige Fragen» (or «Häufig gestellte Fragen»), «Frequently asked questions»
  (and «FAQ») and «Questions fréquentes» (or «Foire aux questions»); the translation prompt maps one to the other (`FAQ_HEADINGS`), so a translated
  guide keeps its FAQPage JSON-LD and the Cálida accordion.
- **«Ocultar a Google» (`articles.google_noindex`, 1.52.0).** `PUT /api/blog/posts/:id`
  with a strict boolean `google_noindex` sets it on the post **and every translation of
  it** (one flag per group; a new translation inherits it). The page gets
  `<meta name="googlebot" content="noindex, follow">`, no `hreflang`, and no sitemap
  entry; it stays in the blog index, the language switcher and `/api/knowledge`.
  Googlebot only, like biglobster's `googleNoindex`: Bing feeds the AI searches. A PUT
  that changes only this leaves no revision. Default 0, so no existing page changes.
  Tests: `src/api/blog-google-noindex.test.js`, `src/build/google-noindex.test.js`.
- **UI strings** come from `src/i18n/strings/{es,de,en,fr}.js` (`site.t.*`); the browser's
  few strings from `SITE_I18N` in `web/site.js`, keyed by `<html lang>`.
- **Spanish only, on purpose:** the catalogue, cart, B2B area, `/condiciones`, the hero
  game and the panel. A translated page links the catalogue only when the site has one.
- **Legal pages** are translated per language (`site/_includes/legal/<page>.<lang>.njk`,
  same logic in every language); a legal page that is not in the site's
  `default_language` says the default language's version prevails (`legalNotice`,
  `legal_translation_note` in the strings), so a deploy whose default is Spanish reads
  as before. The pages are a basic template for customers with no site of their own,
  not legal advice: the panel says so next to «Datos legales» and «Idiomas», and a
  customer's own legal texts prevail over them.

## Homepage game (`hero_game`)

Opt-in per deploy (panel → Mi sitio → Apariencia → Animación de portada, default
off). "Pedido a pedido": offices order clips, paper, pens or folders; the player
drags the product from the dock to the office before its patience ring runs out;
three lives. Idle, the same simulation plays itself behind the hero text.

- **Rules and drawing are split, as in FlyWell.** `web/game/rules.js` is pure (no
  DOM) and owns every timing — spawn, patience, van travel — so
  `web/game/hero-game.js` only lays out, paints and calls `deliver()`. Tests in
  `src/game/` import across, like `site/_data` tests, so they never reach `_site`.
- **Difficulty is one function**, `ordersPerMinute` in `web/game/traffic.js`.
  Patience and office count are fixed; tune the game there and nowhere else.
- **No customer data in the scene.** The warehouse sign is `company_name`; the
  truck says "Proveedor". The files are passed through one by one in
  `eleventy.config.mjs` so a file added to `web/game/` is not shipped by accident.
- **Playable without a pointer:** keys 1-4 pick a product, arrows pick an office
  (numbered on the canvas), Enter delivers; every order, loss and delivery is
  read out through an `aria-live` line, and the idle demo has a pause button.
  Browsers without `ctx.roundRect` get the plain hero, no Jugar button.
- `prefers-reduced-motion` gets one still frame; the loop stops when the hero is
  off-screen or the tab hidden (the Browser pane counts as hidden — override
  `document.hidden` to watch it there). Best score: `localStorage` `bl-game-best`.

## Panel notices (`site_notices`)

BigLobster's automation (Hermes) leaves notices in a customer's panel with `POST /api/site/notices`
(panel token, `{key, level, title, text, link?}`, from 1.46.0). One row per key, upserted:
identical content is a no-op, so a retry never brings back a notice the customer dismissed;
changed content clears `dismissed_at` and shows it again. `link` must be an `https://` URL.
The panel's overview lists the undismissed ones (`GET /api/site/notices`) and the customer
dismisses one with `POST /api/site/notices/:key/dismiss`. The panel renders every text with
`textContent` only (never `innerHTML`). Tests: `src/api/notices.test.js`.

## Panel password (`POST /api/auth/password`)

One shared password, which BigLobster's agents also sign in with (`BL_SITE_PANEL_PASSWORD` in the
Hermes profile), so the panel has no field to change it: a customer changing it there would lock
every agent out. Since 1.49.0 a signed-in caller can replace it (`src/api/auth.js`, 8-200
characters, `setConfig(..., {rebuild: false})`, 409 `password_from_env` while `PANEL_PASSWORD` is
set). The caller is Hermes' `/conectar/contrasena` page, linked from a Site Launch customer's
welcome e-mail: it e-mails a one-hour link to the customer's address, signs in with the current
password, saves the new one here and then in the profile (and puts the old one back here if the
profile write fails). The manifest says `panel_password_change: true`. Existing panel sessions
stay valid until their 24 h token expires. Tests: `src/api/auth.test.js`.

## Mi servicio (`service_plan`)

The panel's «Mi servicio» tab lists what the customer contracted, which only BigLobster knows.
Hermes writes it with the panel token through `POST /api/site/texts` as one JSON value,
`{billing: "annual"|"monthly"|"", website: bool, agents: [{key, name}]}`, validated strictly by
`src/service-plan.js` (≤20 agents, names ≤80 characters, no other fields). Panel-only: never in
`PUBLIC_CONFIG_KEYS`, returned by `GET /api/site/config` only with a panel session, written with
`setConfig(..., {rebuild: false})` because no page reads it, rendered with `textContent`. Unset,
the tab lists only what every site has and names no plan: never put a plan or a price there that
the site cannot know. The panel has no image-model setting: rentals generate images through
their own OpenRouter key with a model Hermes pins (FAL is gone); the `image_model` key is still
accepted and read by nothing.

## The catalogue

Clients who sell from a distributor feed get a synced catalogue. Shoroban's is Liderpapel:
~14,500 products, arriving as JSON over sFTP (`src/sync/liderpapel/`).

**Two owners, and the split is the whole design.**

- **Feed-owned** — cost (`cost_ex_vat`), price, stock, `feed_active`, plus the physical
  facts: `gtin`, `mpn`, `brand`, weight, dimensions, and the `product_features` /
  `product_images` / `product_documents` child tables. The sync overwrites all of it on
  every run. Editing any of it by hand is pointless; that is why `PUT /api/products/:id`
  accepts only `active`.
- **Ours** — `product_content`: the title and body we write when the feed's are missing or
  poor. **The sync cannot reach this table.** Only `status = 'owned'` renders, so a draft
  never reaches a visitor, and it is what carries our copy through a change of distributor.

**PVP is made by the sync, not at display time.** `price_cents` = PVO × (1 + adjustment) ×
(1 + VAT), through `retailPriceCents()` in `src/sync/liderpapel/parse.js`. The PVO is the
distributor's suggested retail price for its general catalogue (`priceType` `suggestedCI`,
confirmed as the general one by Liderpapel support on 2026-10-13; stored as `pvo_ex_vat`),
and the VAT is the product's own (`vat_rate`, from `VATRates`: 21 % on most of the
catalogue, 4 % on books, 10 % on a few). Brais decided on 2026-10-14 that the site sells at
the catalogue price: a Calipage shop's customers compare against the printed catalogue, and
the old cost × 1.4 published 12,403 of 14,487 products below it. The adjustment is ours: a
general one (`liderpapel_pvo_adjust_pct`, 0 = catalogue price, negative undercuts it) and an
optional one per category (`category_price_adjust`), set in panel → Productos → Precios
(`src/api/pricing.js`). Saving one re-prices the stored catalogue with the same
`retailPriceCents()` and rebuilds once, so the sync and the panel can never disagree by a
cent. Everything else (built pages, JSON-LD, cart, reservations, the B2B discount) reads
`price_cents` and needs no change; never add a markup at read time. A product the feed gives
no PVO for (13 of 14,487) is priced from `cost_ex_vat` at the fixed 40 % fallback margin.
The pre-PVO keys (`liderpapel_margin_pct`, `category_margins`) are read by nothing: reusing
them would have put a 40 % margin on top of the catalogue price the day this shipped.

- **`cost_ex_vat` is the smallest quantity tier.** The feed lists purchase tiers largest
  pack first (10 units at 1.98 €, then 1 unit at 2.38 € with the 20 % below-pack supplement
  included; 2,631 products). The shop sells single units, so its cost is the unit-of-sale
  line (`AdditionalInfo.UVE`), never `PriceLine[0]`.
- **The feed carries several supplier blocks, and the sync reads the configured ones.**
  `liderpapel_supplier_code` is a comma-separated list (`parseSupplierCodes`); Shoroban's
  feed has `CSP` plus `GC2`–`GC5` (Safta, ACCO brands, printer consumables, Wondee: 7,387
  more sellable products, same warehouse, same terms, confirmed by the customer on
  2026-10-14). Ids are disjoint across blocks; the first configured block wins if one ever
  repeats. A block missing from a file (no prices, no descriptions) yields rows priced 0 and
  named by id, never a throw.

Three consequences worth holding on to:

- **`slug` is pinned at first publication and never recomputed.** It derives from the feed
  title, so refreshing it moved a product's public URL every time the distributor reworded
  something, leaving the old one 404ing.
- **`source_fingerprint` is a hash of exactly the facts a sheet is written from** — title,
  description, specs, identifiers, documents; deliberately not price or stock, which move
  every few hours. Comparing the feed's current value against the one stored on an owned
  sheet is how we notice the distributor changed something underneath it, and the same
  comparison decides when a `skipped` product becomes writable again. It is derived at read
  time, never stored as a flag.
- **The sheet queue goes by price, after a priority list.** `PUT /api/product-content/priority`
  (`{"skus": [...]}`, config key `product_sheet_priority`, 200 at most) puts chosen products
  first, in list order. A listed product keeps its place only until someone writes, skips or
  drafts it, so a finished list needs no clean-up. It is client data: never put SKUs in the code.
- **Writes are partial.** An absent field means leave alone; present-but-empty means clear.
  Sending a field the caller never meant to change used to erase it.
- **The distributor's figures never leave the server unauthenticated.** `cost_ex_vat`
  (what the shop pays) and `pvo_ex_vat` are stripped by `publicProduct()` in
  `src/api/products.js` from every unauthenticated response; the panel and the agent get
  the full row. The routes return `SELECT *`, so a new confidential column goes on that
  list, not on a per-route allow-list someone has to remember.

**The distributor's old shop URLs are redirected by shape** (`src/legacy-urls.js`,
mounted in `server.js` after the per-path `redirects` table). A client who moved here from
the Liderpapel/Calipage white-label shop still has its URLs indexed, and Search Console
reported ~1,000 of them as 404 (2026-10-20): `/product/<id>-….html` and any `PStores`
URL carrying `codProduct=<id>` go to `/productos/<slug>` (the feed id is the `sku`; the clean form, never `.html`), a
`/cat/<n>-<slug>.html` or `/searchcat/…` category goes to `/productos/categoria/<slug>/`
when that page is built, and everything else (filtered listings, products no longer sold,
categories we do not have) goes to `/productos/`. The old `/legal-conditions.html` goes to
`/condiciones`, and a path that is a quoted link (`/'https://…'`, indexed from a broken
feed description) to `/productos/`. Targets carry the trailing slash on
purpose: the static mount adds a second 301 to a directory without one. Nothing else matches, so the site's own
URLs are untouched. Use the `redirects` table for one-off dead paths, not for these.

**A built page has one address.** `express.static` with `extensions: ["html"]` answers
both `/productos/x` and `/productos/x.html`; the canonical, sitemap and every internal
link use the first, yet Google crawled the twin and reported ~21,000 of them as
"alternate page with proper canonical" (2026-10-30). `src/clean-urls.js` 301s any built
`.html` (and `/index.html`) to the clean address, query kept; `/404.html` and files that
are not built pages (`web/`) are left alone. Never link or redirect to the `.html` form.

**A product without a page is redirected, not a 404** (`src/discontinued-products.js`,
mounted after both static mounts, so it only runs when no built page exists). A product
is built only while `active = 1 AND feed_active = 1`, and the sync resets `feed_active` on
every run, so SKUs of the GC2-GC5 supplier blocks vanished and came back between syncs; Google
crawled them while absent and Search Console failed the 404 validation on 229 of them
(2026-11-26). When `/productos/<id>-<slug>` has no page but the row exists, it answers a
**302** (the product may return, and its own URL then wins again) to
`/productos/categoria/<slug>/` if that page is built, else `/productos/`. A slug with no
row stays a 404. The cause, a sync that drops those blocks intermittently, is not fixed here.

**The same holds for listing pages** (`emptyListingHandler`, same file), which are built
only while they have a product. An unbuilt **brand page** (`/productos/marca/<slug>/`) or
**numbered shop page** (`/productos/343/`, past the end after the catalogue shrank; failed
the validation on 2026-12-19) answers a 302 to `/productos/` whatever the slug: the feed
renames brands and overwrites the old name (Sprintjet became Evolution), so no row can
recognise it, and Google only knows the ones that existed (Brais, 2026-12-22). A
**category** does so only while some product row, hidden ones included, carries it; an
unknown one stays a 404. The category slug set is cached for a minute: building it costs
~15 ms of event loop on 20,000 products.

**A feed link wrapped in stray quotes is repaired at build time**
(`src/content/product-description.js`, the sanitizer for product descriptions): an href
like `'https://www.hp.com/learn/ds/'`, sometimes after a `/`, is read as a path on this
site and 404s. It is unwrapped in `transformTags`, before the scheme check, so a quoted
`javascript:` URL is still rejected.

## B2B area (trade prices)

Opt-in per deploy (`b2b_enabled`, default off; panel → Profesionales). The
admin creates business accounts; each gets an emailed one-time link to choose its own
password (the admin never sees it), then signs in at `/profesionales` and sees a percentage off
retail per catalogue category, with a general fallback. `src/api/b2b.js` holds all of it.

- **The static pages keep the retail price.** `web/cart.js` rewrites prices for a
  signed-in account from `GET /api/b2b/me`; `POST /api/reservations` re-prices server-side
  from the session cookie. The browser's figures are display only. `b2bPriceCents` and
  `vatCents` exist in both files and must stay identical to the cent.
- **A B2B reservation never shows the IBAN.** With `bank_iban` set, a retail reservation
  answers (and emails) the bank details, amount and reference; a B2B one gets "your usual
  payment terms" instead (`paymentInstructions` in `src/api/reservations.js`). The
  bank keys are public config on purpose: every buyer is shown them, and the build words
  the cart and the terms page from them.
- **Trade prices exclude VAT.** `price_cents` has the product's own rate baked in
  (`products.vat_rate`, carried to the browser as `data-vat-rate` and on each cart item);
  `b2bPriceCents` takes the discount off and divides that rate back out, rounding once. The
  VAT on a cart is grouped by rate, each group rounded once (`vatCentsByRate` and
  `cartVatCents` must agree). A B2B reservation stores net unit prices and total with
  `vat_included = 0` and the VAT in `vat_cents`; every other row keeps `vat_included = 1`.
  `B2B_VAT_RATE` (21 %) is only the fallback for rows and cart items from before `vat_rate`
  existed.
- **The B2B session is never signed with `jwt_secret`** — it uses a key derived from it.
  `requireAuth` and the inline checks in `products.js` / `blog.js` accept *any* token
  signed with `jwt_secret` as a panel admin, so a B2B token signed with it would be a
  panel login for every trade customer. `src/api/b2b.test.js` asserts this.
- Discounts and the general % are written without `setConfig`: they are in no built page,
  and a rebuild of ~14,500 pages for a discount change would be pure cost.

## Shipping zones (`shipping_zones`)

Config key holding JSON `[{id, label, price_cents}]` (`src/shipping.js`), prices
VAT included. Empty = no selector, checkout as before. With zones, the cart shows a
«Zona de envío» select plus a fixed «Otros destinos» option that disables the buy
button; `POST /api/reservations` re-checks it (400 for `otros`, missing or unknown
zone) and **adds the zone's price to `total_cents` and the transfer amount**,
recording `shipping_zone` (label) and `shipping_cents`. A B2B order takes the price
net of VAT and carries it in `vat_cents` at `B2B_VAT_RATE`, grouped with the lines
(`cartVatCents` in `web/cart.js` must agree to the cent). No panel editor: set it
through `POST /api/site/texts` (`shipping_zones`, validated strictly). Shoroban:
Península 700, Portugal 1400, Baleares 1000.

## Delivery address at checkout

Asked on **every** order (Brais, 2026-11-16), B2B and pick-up shops included.

- **The address is typed with suggestions, never forced from them.** `web/cart.js`
  (`initAddressAutocomplete`) calls our own `GET /api/address/suggest?q=`
  (`src/api/address.js`), which asks CartoCiudad (IGN, official Spanish data, no key) and
  returns `{label, street, postal_code, city}` for portals and streets only. The browser never
  talks to a third party, so the CSP, `/cookies` and the visitor's IP are untouched; only the
  typed text goes out, from our server (privacy §4 says so). IGN asks for attribution: the line
  under the field. **Any upstream failure answers `{suggestions: []}`** (and never logs the typed
  text): the four fields (`address`, `address_extra`, `postal_code`, `city`) are plain inputs,
  which is also how a Portuguese address gets in — CartoCiudad is Spain only.
  `ADDRESS_API_URL` exists only so tests can point at a fake.
- **The server is the boundary.** `POST /api/reservations` refuses an order with no address
  (400, same "reload the page" hint as `accept_terms`), strips control characters, clips lengths,
  and stores one formatted line in `reservations.shipping_address` (`formatShippingAddress`,
  `src/shipping.js`). It reaches the owner's email, the customer's copy and the panel's order
  card. A card order is mailed from the MONEI callback, which reads the stored column.
- **The postal code picks the shipping zone.** `web/postal-region.js` is one pure module
  (`postalRegion`: Spanish 5-digit codes by province prefix — 07 Baleares, 35/38 Canarias,
  51 Ceuta, 52 Melilla — and Portuguese `NNNN-NNN`), shipped to the browser as a passthrough
  and imported by `src/shipping.js`, so the page and the server cannot disagree. A zone in
  `shipping_zones` carries an optional `region` (one of `REGIONS`); with none, its `id` is used
  when it equals a region name (Shoroban's ids are expected to be `peninsula`/`portugal`/`baleares`
  — **verify against its config before release**, else add `region` through `POST /api/site/texts`).
  Typing a postal code selects the zone, or «Otros destinos» when no zone serves that region; a
  manual choice that disagrees shows a **non-blocking** warning. Deploys whose zones carry no
  region see none of it.
- **Not built:** server-side rejection or flagging of a zone/postal-code mismatch (the owner
  sees both in the email), B2B prefill, editing the address in the panel. CartoCiudad's request
  limits are undocumented; the 10 min cache and the 60/min rate limit are our own guard.

## Card payments (MONEI)

Opt-in per deploy: `MONEI_API_KEY` in the environment **and** an https `site_url`
(or `SITE_URL`), checked by `isMoneiConfigured()` in `src/monei-config.js`. Missing
either, nothing changes. The customer is redirected to MONEI's hosted payment
page, so no card data reaches this server or its JavaScript (PCI SAQ-A): there is
no `monei.js`, no iframe, no card field of ours. Verified end to end against
MONEI's test environment on 2026-11-12.

- **Flow.** `POST /api/reservations` with `payment_method: "card"` prices the order
  server-side, inserts it as `awaiting_payment`, creates the payment
  (`createMoneiPayment`, `src/api/monei.js`, `Authorization: <key>` with no
  `Bearer`) and answers `redirect_url`; `web/cart.js` does `location.assign`. The
  cart in `localStorage` is kept until `/pedido-recibido` empties it, so a
  customer who cancels on MONEI's page finds it intact. `failUrl` returns to
  `/carrito?pago=error`, `cancelUrl` to `/carrito`.
- **The callback is the only thing that changes an order.** `POST /api/monei/callback`
  (`MONEI-Signature`: `t=…,v1=…`, HMAC-SHA256 of `"<t>.<raw body>"` keyed with the
  API key, constant-time compare, non-`v1` schemes ignored). Returning to
  `/pedido-recibido` proves nothing, and the page says so. It must stay mounted
  **before** `express.json()` in `src/server.js`: the signature covers the exact
  bytes, and a parsed body can never be verified. No time window on `t`: MONEI
  signs a payment callback once and may retry it hours later.
- **What the callback checks.** The payment id must equal the stored
  `monei_payment_id` (404 otherwise, so MONEI retries); on `SUCCEEDED` the amount
  and currency must equal what the server priced, or nothing is applied and it is
  logged («REVISAR»). `SUCCEEDED` sets `paid_at` and `confirmed` in one `UPDATE …
  WHERE paid_at IS NULL`, which is what makes a retry a no-op; a late success on an
  order already cancelled still counts (the money was taken). `FAILED`, `CANCELED`
  and `EXPIRED` cancel an unpaid `awaiting_payment` order.
- **Emails wait for the callback.** A card order is announced (owner and customer)
  from the callback, through `src/mail/reservation-mails.js` (shared with the
  checkout), so an abandoned payment page never reaches the owner as an order.
  Every attempt is a new reservation; abandoned ones stay `awaiting_payment`, like
  an unpaid transfer.
- **Never card:** B2B accounts (they pay as agreed), and any page that does not send
  `payment_method: "card"` (a cached page from before this existed keeps the old
  behaviour instead of leaving an order waiting for a payment its customer was
  never sent to). `GET /api/reservations/payment-options` tells the cart whether to
  show the card option.
- **The key is environment-only**, never a config row or in `PUBLIC_CONFIG_KEYS`:
  it also signs every callback. `MONEI_API_URL` exists only so tests can point at a
  fake.
- **Legal pages read `site.card_payments`** (`site/_data/site.js`) at build time, so
  turning card on or off needs a restart, which rebuilds. With it on the terms stop
  saying the site takes no card payments, refunds go back by the same means, and all
  three pages name MONEI. `src/build/legal-card-payments.test.js` builds both.
- **Testing for real.** MONEI cannot reach `localhost`: use a tunnel
  (`cloudflared tunnel --url`) and set `SITE_URL` to it. Test key `pk_test_…`; card
  `4444 4444 4444 4422`, 12/34, CVC 123, then «Complete» in the 3D Secure simulator.
  Not built: refunds or card status in the panel (use MONEI's dashboard), a panel
  field for the key.

## Servicios blocks (`servicios_blocks`)

Optional, per deploy, empty = `/servicios` exactly as before. One public config key,
JSON, set through `POST /api/site/texts` (validated strictly) — `src/content/servicios-blocks.js`:

- `overview`: array of icon names (the list `ICON_NAMES`, each drawn by `icon.njk`;
  no emoji on the site). Turns the body's own `##` sections into a card grid above
  everything (title, first paragraph, anchor), icon by position. It is derived, so it
  cannot drift from the text; `anchorSections` writes the `id`s onto the **sanitized**
  HTML in `site/_data/site.js`, before any Cálida transform, and only when `overview`
  is set (every other deploy's HTML is byte-identical).
- `ai`: `{title, intro, url, label, cards[{icon,title,text}]}` — partner cards plus an
  optional outbound link (https only, no credentials, `rel="noopener"`; no `url` = no
  button, which is how Shoroban states a tech partner without naming or linking it). Content, not code: the
  package carries no customer wording and no partner's name. The link adds no cookie
  and no request from the page (it is an `<a>`); `/cookies` and `/privacidad` need no
  change. If the cards describe a third party's service, say so in `intro`: the
  customer is the seller on the legal pages, not the partner.
- Order on the page: overview → `ai` → body. A text about the partner goes in
  `page_servicios_desc` as one more `##`. Rendered by `servicios-blocks.njk`
  (`.svc-*` in `web/style.css`, tokens only, so Clásico and Cálida both work).

## Legal pages — they describe the code, so they move with it

`/aviso-legal`, `/condiciones` (sales terms, only with a catalogue), `/privacidad`,
`/cookies`, `/uso-de-ia`. The **customer** is the titular, controller and seller,
under Spanish law; the company that builds and hosts the site is named nowhere
on them (only as "proveedor de alojamiento y mantenimiento técnico"). Every fact
comes from config (`legal_*`, `biz_phone`, `bank_iban`, `sales_shipping_text`,
`legal_adr`), and each section renders only when its feature is on.

Each page's body lives in `site/_includes/legal/<page>.{es,de,en,fr}.njk`, with the same
`{% if %}` / `{% for %}` logic in every language (`src/build/i18n-legal.test.js` counts
them). **A fact changed in one changes in all four**; the text in the site's default
language is the binding one (Spanish unless `/setup` chose another). `/condiciones` stays
Spanish only.

The pages state what the code does, so a code change can make them false:

- **A new cookie or `localStorage` key** goes on `/cookies`. The site has no
  consent banner because everything it stores is strictly necessary or asked
  for; a key that is not would need consent, and a banner.
- **A new third-party request** from public pages (script, font, image host)
  goes on `/privacidad` and `/cookies`. Fonts are self-hosted in `web/fonts/`
  for this reason: Google Fonts sent every visitor's IP to Google.
- **Retention is enforced, not promised.** `src/privacy/retention.js` deletes
  contact messages after 24 months and orders after 6 years, daily; the policy
  reads the same constants (`retention-periods.js` → `site.retention`).
- **Checkout requires accepted terms** (`accept_terms`, stored as
  `reservations.terms_accepted_at`) and the button says «Comprar ahora»
  (Brais's decision, 2026-11-06, replacing the statutory «Confirmar pedido con
  obligación de pago» of TRLGDCU art. 98.2 — a legal risk he accepted). The screen says «Pedido recibido»:
  the terms make the contract when the business confirms, not on submit.
- **Promises depend on what the deploy can do.** Emailed copies are promised only
  when `site.mail_configured` (SMTP set). `/uso-de-ia` and the footer must not
  promise human review before publication: agents can publish posts and product
  sheets directly. Add a review gate in code before ever claiming one again.
- **Card payment changes three of these pages**, only when `site.card_payments`
  (see "Card payments (MONEI)"): terms §4 and §6 and the refund line, privacy §3-§4,
  cookies §3, and their «Última actualización» date. MONEI's own page sets its own
  cookies; this site loads nothing from MONEI, so `/cookies` only points to it.
- Wording follows `bank_iban` and, with MONEI on, card the way `paymentInstructions`
  does: `site.shop_payment_line` (meta descriptions) and `site.shop_hero_line` (the
  /productos/ hero: payment plus the delivery zones, free ones first) both come from
  `src/content/shop-lines.js`; never promise "sin pago por adelantado" again.

## Panel agent (`src/api/chat.js`): propose, preview, apply, undo

The «Agente de marketing» never writes on its own. Its `<ACTION>` blocks (every one in a
reply, in order, against a working copy so two edits of one key chain) are **planned**
into `{key, before, after}` changes and stored as a `chat_proposals` row; the panel shows
a line diff and nothing reaches the site until the customer presses «Aplicar»
(`POST /api/chat/proposals/:id/apply`) — the preview is the confirmation. Apply refuses
(409) if any key no longer equals the `before` the customer read; a newer proposal
supersedes a pending one. On 2026-12-17 a one-paragraph request for Shoroban's Servicios
replaced `page_servicios_desc` with one sentence and erased the page; a whole rewrite
that keeps less than half of a long `_desc`/`_body` is now flagged in the preview
(`warning: "replaces_most"`) instead of refused, because the customer sees it and can undo it.

- Actions: `replace_in_text` (one exact passage, must occur once), `update_texts` (whole
  values: page texts, highlights, alt texts, `biz_hours`, and the shop block titles only
  on a site with a catalogue; `KEY_LABELS` in `src/content/content-labels.js` is the
  list), `update_servicios_ai` (title/intro/label/url/cards of `servicios_blocks.ai`;
  `url: ""` drops the button) and `update_servicios_blocks` (the whole JSON, `null`
  clears), plus `create_article`. Structured values go through `isValidServiciosBlocks`.
- The agent is shown the current texts (8,000 characters each) and `servicios_blocks`
  pretty-printed, so it can quote them.
- Translations run after apply, tagged with the same batch.
- **Scope, not just safety** (`src/content/scope-check.js`). Each change carries `notes`:
  the `##`/`###` sections, links, partner cards or button it removes, each marked
  `unrequested` when the customer's own message did not name it (shown in amber). A reply
  that says it cannot do something (`refusesInText`) and sends an action anyway proposes
  nothing: that was the 2026-12-17 reply. The prompt opens its action list with scope
  rules: change only what was asked, keep everything else word for word, ask when
  ambiguous, say «no puedo» with no action.

**Content history (`config_revisions`).** `setConfig` / `setConfigI18n` keep the value
they replace, in the same transaction, for every key in `CONTENT_HISTORY_KEYS`
(`TRANSLATABLE_CONFIG_KEYS` + the shop titles; never settings, secrets or legal data),
30 per key and language. `opts.author` labels the row (`panel`, `agente`, `translation`,
`revert`, or the `author` a caller sends to `POST /api/site/texts`); `opts.batch` groups
one change. `POST /api/site/texts/revert` restores one revision (`revision_id`) or undoes
a batch (`batch`), refusing with 409 when a key of the batch was written again later.
The panel shows it in Mi sitio → Páginas → Historial de cambios, and a «Deshacer» under
every applied proposal. A restore is itself a write, so it can be undone too.

## Customer configuration

Per-customer setup runs through `/setup` and the panel, not through code. Company name,
sector, OpenRouter key and panel password are wizard inputs.

The agent defaults to `anthropic/claude-haiku-5.5` on OpenRouter (`DEFAULT_AGENT_MODEL` in
`src/ai/agent-config.js`, shared by the chat and the translations; the panel's featured option posts the same id; $0.10 / $0.50 per million tokens on 2026-12-17). It is paid,
billed to the customer's own OpenRouter key. Brais moved it from `openai/gpt-oss-120b` on 2026-12-17,
after gpt-oss ignored "change only this" and erased Shoroban's Servicios; a paid default exists since
2026-10-09 because free models train on prompts. A customer with `gpt-oss-120b` saved keeps it (it
shows as their custom model). **Only the configured model may propose changes**: a reply from a
`FREE_MODELS_FALLBACK` model is text only, and `chat_history.model` records who answered.
`scripts/eval-panel-agent.mjs` runs the Shoroban scenarios against the real model (a few cents). The free models in
`FREE_MODELS_FALLBACK` are now only the last resort when the paid one is rate-limited (429) or the key has no
credit (402); any other upstream error is still a 502. A customer who saved the old free default keeps it (it shows as their custom model).
`CONTENT_AGENT_MODEL` is documented but never read; the model lives in the `ai_model` config
row, set from the panel. **Do not change the default again** without an explicit decision; it
changes the unit economics of every deployment.

## WhatsApp add-on (`whatsapp_bot_enabled`)

Opt-in per deploy, off by default. The site's own part is small: `GET /api/knowledge`
(`src/api/knowledge.js`; Bearer `KNOWLEDGE_API_TOKEN`, else the write-only config key
`knowledge_api_token` that Hermes saves, `src/knowledge-token.js`; 404 with neither) feeds the central
bot, and `src/api/conversations.js` proxies Chatwoot for the WhatsApp tab in Mensajes
(`CHATWOOT_BASE_URL` / `CHATWOOT_ACCOUNT_ID` / `CHATWOOT_API_TOKEN`, 404 while unset). The
browser never sees the Chatwoot token, and a reply is refused server-side unless the
conversation is human-owned (`open`) and inside WhatsApp's 24 h window — the UI gate is not
the boundary. Everything else lives elsewhere: Chatwoot CE (central, one Account per
customer) and the bot service in `hermes-sandbox/scripts/whatsapp-lead-bot`. Onboarding
checklist: `ONBOARDING-WHATSAPP.md`.

- **The bot says nothing that is not in `/api/knowledge`**, so the payload is the offer:
  `business` (+ `site_url`), `pages` (the four editable pages as plain `text` — the
  prose of quienes/servicios/contacto lives in `page_*_desc`, which the first version
  dropped whenever a subtitle was set), `products`, `categories`, `faq` (the FAQ blocks
  of published posts, via `buildFaqLd`), `articles`, and `operational_facts` derived
  from config (payment line from `bank_iban`, `sales_shipping_text`, `biz_hours`,
  `b2b_enabled`, SMTP state) — never a promise the deploy cannot keep. A catalogue
  client has ~14,500 products and the whole payload goes into one prompt per turn, so
  `products` is a **sample of 60** — owned sheets (`product_content.status = 'owned'`,
  our copy, not the feed's) first, then in stock — and `categories` lists the whole
  catalogue with counts and URLs for everything the sample lacks. URLs are the clean
  paths the server serves (`/productos/<slug>`, `/blog/<slug>`; a trailing slash 404s).
  The `etag` hashes the content, not the clock. Tests: `src/api/knowledge.test.js`.
  Every product (sample and search) carries `price_eur` (public, VAT included) and
  `price_eur_net` (v1.44.0): the same price less the product's own `vat_rate` (21, 10 or
  4 %), computed with `b2bPriceCents` so it matches the B2B arithmetic. The assistant and
  the phone agent quote it once the visitor says they are a company; they never divide by
  1.21 themselves.
  **The sample is not the catalogue, so the payload advertises `catalogue.search_path`
  (`GET /api/knowledge/search?q=`, same Bearer)**: the bot calls it on every turn with the
  visitor's message and gets the real products (slug, price, owned name) and categories for
  what was asked — every word first, then any word. A word matches by its stem
  (`searchStem`: «leds» finds «LED», «lápices» finds «lápiz») and ranks by whole words,
  plural or singular (`wordVariants`, through the `kw_has_word` SQL function), in the name
  first, before substring hits, then in stock: «coco» is no longer «cocodrilo» (2026-12-12;
  it is also the phone agent's live order lookup, so ~140 ms worst case on 20k rows matters).
  Two-letter words count («HP», «A4», «XL»; two-letter function words are stopwords), and
  digits followed by one or two letters are one model term matched joined, spaced or
  hyphenated: «305 XL» finds «305XL» and the reverse, «50 ml» finds «50ml». Letters then
  digits are never joined («HP 305» stays two words). Before this, «cartucho HP 305 XL
  negro» ranked Epson cartridges listing «XP-305» first, since only «305» and «negro»
  counted (Shoroban, 2026-12-17).
  Categories match the same stems with accents and case ignored: they are grouped in SQL and
  compared in JS through `normalizeForSearch`, since SQLite's `lower()` folds ASCII only and
  «lámparas» never found «Lámparas». Before
  it existed the model invented three pens with prices and 404 links on Shoroban's first
  day (2026-10-15); the bot now also strips any site URL that is not in its reference.
- **`business_rules` (from 1.43.0)**: the client's own rules for its assistant (Mi sitio →
  Asistente de IA → Reglas de tu asistente, or Hermes from the connect page): `sells`,
  `takes_orders`, `orders_how`, `payment`, `handoff`, `never_promise`, `notes`, in
  `src/business-rules.js`. Absent when nothing is filled. They are instructions from the
  business, not site content: never public (only `GET /api/site/config` with a panel
  token), never editable by the panel agent, not translated. The bot turns them into its
  rules text (`hermes-sandbox/scripts/whatsapp-lead-bot/src/rules.js`); the chat and the
  phone receptionist both follow them.
- For a client whose prices are public (any catalogue client), set `answersPricing: true`
  on its entry in the bot's registry, or the bot escalates every price question.
- `whatsapp_bot_enabled` is in `PUBLIC_CONFIG_KEYS` and gates the AI sections of
  `/uso-de-ia` and `/privacidad`; since v1.24.0 the panel sets it (Integraciones → "Asistente
  de IA", the checkbox) through `POST /api/site/texts`.
- **The web-chat widget is two config keys**, `chat_widget_base_url` (the Chatwoot origin)
  and `chat_widget_website_token` (the inbox's website token: `^[A-Za-z0-9]{10,64}$`), set
  in the same panel block or by Hermes through `POST /api/site/texts` with the panel token
  (Site Launch step 8, Contract 2: Hermes provisions the inbox and sets them, nobody pastes
  anything). Env `CHAT_WIDGET_BASE_URL` / `CHAT_WIDGET_WEBSITE_TOKEN` win over the panel,
  key by key, through `getChatWidgetSettings()` (`src/chat-widget.js`, the shape of
  `src/turnstile.js`); a malformed env value is ignored. They are **not** in
  `PUBLIC_CONFIG_KEYS`: the build and the CSP read the resolver, and `GET /api/site/config`
  returns the stored values only with a panel session. Until v1.39.0 they were
  `chat_widget_url` / `chat_widget_token`; `database.js` copies an old value once at start
  and keeps the old row so a rollback still finds it. The block has a `?` button opening a
  `<dialog>` with the customer instructions. With both set, `base.njk` loads the Chatwoot
  SDK (left side; WhatsApp owns the right), `/cookies` lists `cw_conversation`,
  `/privacidad` and `/uso-de-ia` describe the chat, and `src/csp.js` adds the origin
  (script, frame, img, connect + `wss:`) to the CSP header, which `server.js` builds per
  request. Either cleared = no widget after the rebuild `setConfig` schedules. The URL
  validator accepts an https origin only: it is interpolated into every page and into the
  header. Tests: `src/build/chat-widget.test.js` (real builds) and `src/api/site.test.js`.
- Visitor and lead content in the panel is built with `createElement`/`textContent`, never
  string-built `innerHTML`. An explicit `display` on a class that is also used with
  `[hidden]` needs a paired `.class[hidden] { display: none }` rule, or the element shows
  regardless of the attribute (the unread-badge bug).

## Client-facing documents — treat as published

Read by customers or handed over at onboarding. Never let internal notes or debugging
detail leak into them:

`INSTRUCCIONES-CLIENTE.md` and `USER-GUIDE.md` (and their PDFs) · `FORMULARIO-CLIENTE.md` ·
`ONBOARDING-INTERNO.md` · `RELEASE.md` · `DEPLOY.md`

If a change alters what a customer sees or does, say so explicitly.

**The user guide exists in two languages and is edited in both at once** (Brais, 2026-12-20):
`INSTRUCCIONES-CLIENTE.md` (Spanish) and `USER-GUIDE.md` (English, which names panel buttons by
their Spanish label with the English meaning, since the panel is Spanish only). A change to one
goes into the other in the same PR: CI fails a PR that edits only one
(`scripts/check-user-guides.mjs`), and `scripts/user-guides.test.mjs` fails if their headings,
tables, lists and steps stop matching. Nobody regenerates the PDFs by hand: br41s/biglobster's
`user-guides.yml` workflow rebuilds both from this repo's `main` (daily and on demand) and
publishes them as `https://biglobster.top/guia-uso.pdf` and `/user-guide.pdf` (the English one with
`scripts/generate-client-pdf.mjs USER-GUIDE.md --lang en`), which Hermes'
connect page and e-mails and the shop's welcome e-mail link.

## Language

Customer-facing content and docs are in **Spanish**. Match the surrounding language.

## Before declaring done

- The `verify` skill (`.claude/skills/verify/`) ran on any change to behaviour: the real site on a
  throwaway database, looked at and pushed until it breaks. A bug it missed goes into it
- `npm run build` passes
- The affected page renders in `_site/`
- No customer-facing document contradicts the change
- On anything touching the catalogue, `scripts/smoke-test.sh <url>` — it now fails if the
  product count collapsed, which is the one failure every other check answers 200 through

**Every change ships to the reference instance first** (`https://cliente.biglobster.top`,
`role: reference` in `fleet/manifest.json`; Brais, 2026-12-09). Since 2026-12-16 it is the
canary: a Site Launch customer created through `/conectar` (Coolify app `s-he6wun`, Hermes
profile `bl-canario`), running what a fresh customer gets, monitored; an option is switched
on there before any client gets it; a change reaches a client only once it is green there (`fleet-check`
and the maintenance agent without alerts). New features that change public HTML or URLs
ship off for clients and are switched on per client; `single-language-snapshot.test.js`
proves a client that switches nothing on sees no change. Options are not retired for lack
of use. Mutually exclusive options (the five `site_style` layouts) run one at a time
there; the rest are covered by their build tests and local screenshots. Full procedure:
RELEASE.md, «Funciones nuevas».

**The reference instance has no catalogue**, the one option it cannot run. It
auto-deploys `main`, runs with `STAGING=true` and the access gate below, and its content
is a fictitious business written by `scripts/seed-demo.mjs` in es, de and en (pages, posts, FAQ, images;
dry run unless `--write`, idempotent, backup first). A green smoke test there proves nothing
about the catalogue: no API creates products. Verify catalogue work against a local
instance seeded from a real feed.

## Access gate (`SITE_ACCESS_USER` / `SITE_ACCESS_PASSWORD`)

Opt-in HTTP Basic Auth for the whole public site (`src/middleware/site-access.js`, mounted
in `server.js` right after the security headers, so a 401 carries them and `X-Robots-Tag`).
For the test instance and for showing a client's site before its DNS moves.

- **Unset = nothing mounted.** `mountSiteAccess` mounts no middleware, and
  `src/middleware/site-access.test.js` checks that the status, body and headers match an
  app without it. Only one of the two set throws at boot, on purpose.
- **`/api/*` and the panel stay outside** (`/panel`, `/panel.js`, `/style-panel.css`,
  `/fonts/`): agents, `fleet-check.mjs`, the site's own fetches and the MONEI callback
  use them (`fleet-check.mjs` counts the gate's `401` + `WWW-Authenticate: Basic` on `/` as up,
  then reads the version through `/api`). The one exception is `POST /api/setup/complete`, the unauthenticated first-run
  takeover. The exemption is decided on the decoded, normalised path: `express.static`
  resolves `..`, so `/api/../index.html` must be gated.
- Constant-time compare on SHA-256 digests; only wrong credentials count, 10 per 15 min per
  `clientIp(req)`, then 429 for every request from that key. Gated responses are
  `Cache-Control: private, no-store`, so Cloudflare never serves one to a visitor without
  the password.
- `scripts/smoke-test.sh` and hermes' `bl_site_health` read the credentials from the
  environment (hermes: `BL_SITE_ACCESS_USER` / `BL_SITE_ACCESS_PASSWORD` in the profile)
  and send them to the site's own host only.

## Agent manifest (`GET /api/agent/v1/manifest`)

Authenticated (`requireAuth`). Tells BigLobster's agents what this site can do, in the
shape every platform adapter in hermes-sandbox returns (`tools/site_adapters`, plan in
`docs/platform-agnostic-agents.md`): live languages (from `loadI18n`, so an extra language
counts only once its home title is translated), which of the four pages have a title,
whether there is a catalogue, and fixed capabilities (`revisions`, `conditional_write`,
`translations`, `buy_buttons`, `test_mode`, `publish_modes`). Labels and booleans only:
the only config value it returns is the public `site_url`. **When a release changes what
an agent can rely on, change `buildManifest()` in `src/api/agent.js` with it**: the
agents read this instead of comparing version numbers. Older sites answer 404 and Hermes
derives the same shape from `/api/site/config`, `/api/site/status` and
`/api/products/count`. Tests: `src/api/agent.test.js`.

## Site backups (`GET /api/site/backup`)

Website Maintenance (hermes-sandbox) pulls one backup a day per site and keeps the last
three; the site only produces it. `requireAuth`, the same panel token as `/status`. The
contract Hermes depends on: `200`, `application/gzip`, `Content-Disposition: attachment;
filename="bl-site-backup-<YYYYMMDD-HHMMSS>.tar.gz"` (UTC), `Content-Length`,
`X-Backup-Sha256` (hex, whole file), `Cache-Control: private, no-store`; a second request
while one runs gets `503 {"error":"backup_in_progress"}`. Change it only with the Hermes
side in the same release.

- **The archive** (`src/backup/site-backup.js`): `backup.json` (`format`, `app_version`,
  `created_at`, `uploads`), `app.db`, `uploads/…`. Nothing regenerable (`_site*`,
  `data/tmp`). The tar writer is ours (ustar, regular files and directories only) so no
  client gets a new dependency; `src/api/site-backup.test.js` reads it back with the
  system `tar`.
- **`app.db` comes from `db.backup()`**, SQLite's online backup API, which copies in
  steps between turns of the event loop and restarts if another connection writes.
  Never a file copy (WAL) and never `VACUUM INTO` (synchronous: a catalogue client's DB
  would freeze the site for seconds).
- **Written to disk, then streamed**: a `.backup-*` temp directory beside `DB_PATH`,
  the one place the code already guarantees is outside every served directory. That is
  what lets the hash and length go in the headers. It is removed on success, on error
  and when the client leaves (the `close` event aborts the work); one left by a killed
  process is swept by the next backup after 6 h.
- **Uploads**: every regular file under `UPLOADS_DIR`; symlinks are not followed and
  hidden files (the logo route's `.logo-*.tmp`) are skipped.
- **No restore endpoint, on purpose.** The manual procedure, the measured cost and what
  the archive holds are in RELEASE.md, «Copias de seguridad».

## Daily maintenance test mode

`POST /api/contact` and `POST /api/reservations` accept `test: true` (strict boolean; the
string `"true"` is an ordinary public request), which runs only with a valid panel JWT in
the header — otherwise `401 { "error": "test_mode_requires_auth" }` and nothing happens.
The caller is hermes-sandbox's `tools/bl_site_health_tool.py`, once each morning.

- Contact: same validation, but Turnstile and the spam gate are skipped, the insert runs
  inside a transaction that is rolled back (no `contact_messages` row, the AUTOINCREMENT
  counter does not move), and only the owner is mailed, subject
  `TEST: el formulario funciona — <empresa>`. The visitor gets nothing and the
  last-contact/last-visitor e-mail status is not touched. Answer:
  `{ success, test: true, persisted, owner_email: { sent, error } }`.
- Orders: full validation, pricing, shipping zone and address, then the reservation and its
  items are inserted in a savepoint that is rolled back. `payment_method: "card"` answers
  `400 { "error": "test_mode_no_card" }` and never reaches MONEI. The owner gets
  `TEST: el sistema de pedidos funciona — <empresa>`, the customer gets no mail, and a
  transfer's reference is `TEST`. Answer:
  `{ success, test: true, persisted, total_cents, shipping_cents, owner_email }`.
- `owner_email.error` is the error class (`err.code || err.name || "send_failed"`), never
  the SMTP message, or `smtp_not_configured`.
- `POST /api/site/notify` takes `operator_copy: true`: with `OPERATOR_EMAIL` set (env only)
  it adds that address as `bcc` and answers `operator_copied: true`; the recipient still
  comes from config, never from the request.
- `GET /api/site/status` reports `test_mode: true`, so the agent can tell an instance that
  supports this from an older one.

### Outbound mail: own SMTP first, the pool's relay as a fallback

`src/mail/mailer.js` `getMailSettings()` resolves SMTP in three tiers: `SMTP_*` env over the
panel's `smtp_*` field by field (as always), and only when that is incomplete the shared
relay `RELAY_SMTP_*` that the BigLobster pool sets on every new instance (Brevo, port 2525:
the Netcup server drops 587/465). A client who saves their own SMTP takes over without anyone
removing the relay; a half-filled panel falls back to the relay whole, never mixed.
`settings.from` is the sender address (`RELAY_SMTP_FROM` / `SMTP_FROM`, else the login: a
Brevo login is not a valid sender). Every send builds its From with `fromHeader(settings,
name)` (an object, so nodemailer quotes the name); an owner notification is named
`ownerNoticeName(company, kind)` («Bicicletas Ondina · Formulario web»), never the visitor's
name, which put every pool site's notices in Gmail spam (2026-12-21), and sets
Reply-To to the visitor or customer, only when `isPlainAddress` (the forms do not validate it).
**Mail to an address a visitor typed never goes through the relay** (`canMailVisitors`): the
contact form's copy and the order confirmation need the client's own SMTP, and
`site.mail_configured` (what the legal pages promise) follows that. Otherwise the relay would
mail any address and text a stranger submits, from our sender, on every pool site at once.
`/api/site/status` adds `smtp_relayed`; the panel's Notificaciones tab reads it (with
`smtp_configured`) to say whether mail goes out through the relay or not at all.
