# Platform-agnostic agents: design proposal

Status: **phase 0 built (2026-12-12), phases 1-3 planned.** Touches three repos:
`hermes-sandbox` (agents, tools, provisioning), `bl-site-package` (reference site),
`biglobster` (checkout, sales copy). Decisions in §8 taken by Brais on 2026-12-12.

## 1. Recommendation in one paragraph

Keep the agents exactly as narrow as they are now, and make the **site** pluggable instead.
Define one small, versioned contract for what an agent may do to a website (read/write posts,
pages, media, redirects, read products, plus a capability manifest), turn Hermes'
`bl_site_*` tools into one `site_*` tool that dispatches to a **per-platform adapter**, and
replace manual provisioning with a **self-serve connect page** where the customer pastes
their URL, we detect the platform, and they click one authorize button. WordPress needs no
plugin for this (its built-in Application Password authorization flow hands us a revocable
credential via redirect), Shopify / Wix / Webflow use OAuth apps, Ghost takes one pasted key,
and the OpenRouter key arrives the same way through OpenRouter's OAuth PKCE flow. Ship
WordPress first: it covers most of the SMB sites we are turning away today.

Not recommended: handing the agents raw CMS MCP servers or REST access, building a PHP plugin
per CMS first, or logging in with browser automation. Reasons in §3.

## 2. Where we are today

- Every rented agent reaches a client site through `bl_site_publish` / `bl_site_redirect` /
  `bl_site_health` / `bl_site_product` (`hermes-sandbox/plugins/bl_site/`, shared client in
  `tools/bl_site_client.py`). They speak bl-site-package's panel API only:
  `POST /api/auth/login` with the panel password → JWT → `/api/blog/posts`,
  `/api/site/texts`, `/api/site/upload-image`, `/api/redirects`, public
  `/api/products/facets`.
- Credentials are typed in by us: `scripts/provision_bl_client.py` writes `BL_SITE_URL`,
  `BL_SITE_PANEL_PASSWORD`, `OPENROUTER_API_KEY` into the profile `.env`. The Stripe webhook
  path (`POST /api/bl/rental/provision`) exists, but only for blank bl-site instances.
- After a Stripe purchase, `biglobster/src/stripe.js` emails the customer: *"Access to your
  website so the agents can publish. We'll tell you which one, depending on your platform"*,
  and the owner gets *"Dar de alta los agentes en Hermes (menos de 24 h laborables)"*. That
  is the manual step.
- The sales voice agent (`hermes-sandbox/voz/agents/biglobster/prompt.md`) says agents
  **do not** work on WordPress, Wix or Shopify and steers those customers to a new site.
- A panel JWT is all-powerful: `requireAuth` accepts any token signed with `jwt_secret` as
  admin. Agents hold the same password the owner uses.
- Several safety properties live in bl-site-package, not in the agents: revision history and
  `base_hash` on `PUT /posts/:id` (Content Updater refuses to run without them), the
  `formatContent` XSS boundary, build-time `guide-buy` prices, translations, the test mode
  Website Maintenance uses.

So the agents are already 90% platform-independent in spirit: one write path, closed action
lists, quality gates in the tool rather than the prompt. What is platform-bound is the
transport and the assumptions the prompts make about bl-site-package features.

## 3. Options considered

| Option | Customer effort | Our effort | Keeps our guarantees | Verdict |
|---|---|---|---|---|
| A. Raw CMS access for the LLM (official WordPress / Shopify MCP servers, or REST via a generic HTTP tool) | Low | Low | **No.** Different tool schema per platform, no quality gates before publish, no closed fix list, the model can do anything the credential can (delete pages, change themes) | Reject |
| B. Our own plugin/app on every CMS exposing our API | Medium (install plugin) | **High**: PHP for WP/Woo/PrestaShop, an app for Shopify, nothing possible on Squarespace; plugin review, updates on customer servers we don't control | Yes | Later, only where an adapter can't reach (§7) |
| C. Browser automation with the customer's admin login | Low | High, brittle | No (full admin, 2FA, ToS) | Reject |
| **D. Contract + adapters in Hermes + self-serve connect (recommended)** | **One click per platform** | Medium, linear in platforms | **Yes**: same tool, same gates, scoped revocable credentials | **Adopt** |

D also respects Hermes' own invariants: the tool schema is identical whatever the platform
(prompt cache unchanged per conversation), capability lives in a plugin
(`plugins/site/`, `kind: backend`, no upstream file patched), and a rental still has exactly
one write path.

## 4. The design

### 4.1 The site contract (SiteAPI v1)

A platform-neutral description of what an agent may do. It is a Python interface inside
Hermes (the adapters implement it) and a JSON shape the tool returns; bl-site-package is its
reference implementation.

**Manifest**, read once per run, cached per profile:

```json
{
  "contract": "1",
  "platform": "wordpress",            // bl-site | wordpress | shopify | ghost | webflow | wix
  "site_url": "https://example.com",
  "languages": ["es"],
  "capabilities": {
    "posts": "rw", "pages": "rw", "media": "w",
    "redirects": "rw" | "none",       // WP: only with the Redirection plugin (§8d)
    "products": "r" | "none",         // WooCommerce, Shopify, bl-site catalogue
    "revisions": "native" | "snapshot",   // see 4.5
    "conditional_write": true,         // base_hash honoured by the platform or the adapter
    "inline_svg": true | false,        // WP strips <svg> without unfiltered_html
    "translations": "site" | "none",   // bl-site translates itself; others don't
    "buy_buttons": "build" | "link",   // bl-site renders price at build time
    "test_mode": true | false,         // bl-site daily form/order tests
    "publish_mode": "live" | "draft"   // customer's choice at connect time
  },
  "routes": { "blog": "/blog/", "contact": "/contacto" }
}
```

**Operations** (the existing action names, kept so prompts change little):
`list_posts`, `get_post`, `create_blog_post`, `update_blog_post`, `propose_edit`,
`update_page_text` (generalised to `update_page` with a page id), `list_pages`,
`upload_image`, `list_redirects`, `create_redirect`, `search_products`, `product_facets`,
`site_status`. Content is always **Markdown in, platform format out**: the adapter converts
(HTML for WordPress / Shopify / Ghost, Ricos for Wix, rich text field for Webflow). An
operation the platform lacks returns a fixed error naming the capability, never a crash.

The prompts stop checking bl-site-package versions ("needs >= 1.8.0") and check capabilities
instead ("needs `revisions`"). That is the main prompt change, and it also simplifies them
for bl-site clients.

### 4.2 Hermes: one tool, many adapters

```
plugins/site/                      (new, kind: backend; replaces plugins/bl_site over time)
  tool.py          site_publish / site_redirect / site_health / site_product
                   quality gates (_new_post_refusal, unsourced %, word count) stay HERE,
                   so they apply on every platform
  adapters/
    base.py        SiteAdapter protocol + manifest
    bl_site.py     today's code, moved (the client in tools/bl_site_client.py)
    wordpress.py   /wp-json/wp/v2/{posts,pages,media}, Application Password basic auth
    shopify.py     Admin GraphQL: articleCreate/Update, pageUpdate, urlRedirectCreate, products
    ghost.py       Admin API, JWT from the Admin key, ?source=html
    webflow.py / wix.py   later
  detect.py        URL → platform fingerprint (below)
  snapshots.py     pre-write body store for platforms without native revisions
```

The profile `.env` gains `SITE_PLATFORM` and platform-specific secrets
(`SITE_WP_USER` + `SITE_WP_APP_PASSWORD`, `SITE_SHOPIFY_TOKEN`, `SITE_GHOST_ADMIN_KEY`…);
`BL_SITE_*` keeps working as `SITE_PLATFORM=bl-site`. Secrets are read through
`get_env_value` / the secret scope, as today, never `os.getenv`.

**Platform detection** (`detect.py`), cheap and deterministic: `GET /api/site/config`
answers → bl-site; `GET /wp-json/` answers with `namespaces` → WordPress (plus `wc/v3` →
WooCommerce); `/products.json` or `cdn.shopify.com` in the HTML → Shopify;
`/ghost/api/content/` → Ghost; `data-wf-site` → Webflow; `static.wixstatic.com` → Wix;
`static1.squarespace.com` → Squarespace (unsupported, §5).

### 4.3 Self-serve connect: what the customer does

The whole flow is one page, served by Hermes next to the existing provisioning webhook
(`hermes.biglobster.top/conectar`, a plugin route), because that is where state and
secrets already live. biglobster stays a thin shell: it only links to it.

1. **Pays** on biglobster.top (unchanged). Stripe's success page and the confirmation
   email link to `/conectar?o=<signed order token>` instead of "we'll write to you".
2. **Types their website URL.** We detect the platform and show the matching button and a
   one-line explanation in Spanish.
3. **Authorizes the site**, one click:
   - **WordPress / WooCommerce**: redirect to the site's own
     `/wp-admin/authorize-application.php?app_name=BigLobster&app_id=…&success_url=…`
     (URL discovered from `/wp-json/` `authentication.application-passwords`). The
     customer, already logged in to their WP admin, clicks "Approve"; WordPress redirects
     back with `user_login` and a new Application Password. No plugin, no copy-paste,
     revocable from their WP profile at any time. We recommend (not require) approving from
     an Editor account.
   - **Shopify**: "Install BigLobster" → OAuth with scopes `write_content`,
     `write_online_store_navigation` (redirects), `read_products`.
   - **Wix / Webflow**: their OAuth app install.
   - **Ghost**: paste one Admin API key from *Settings → Integrations* (Ghost has no OAuth).
   - **bl-site-package**: "Conectar con BigLobster" from the panel (§4.4), or nothing at all
     for sites we create (provisioning already has the credentials).
4. **Connects OpenRouter**, one click: OpenRouter's OAuth PKCE flow
   (`openrouter.ai/auth?callback_url=…&code_challenge=…`) returns a key the customer owns
   and can cap or revoke in OpenRouter. BYOK stays BYOK; the customer never copies a key.
   FAL / Pexels keys stay optional paste fields for the SKUs that need them.
5. **Chooses** publish mode (live or draft for review, where the platform has drafts) and,
   for recurring agents, runs per week (default 2, as now).
6. **We verify before accepting**: read the manifest, create and delete a draft post,
   upload and delete a 1×1 image, check redirects/products where ordered. A failure is
   shown on the page in plain words with the fix ("your host strips the Authorization
   header: ask them to enable it, or install the Application Passwords fix plugin").
7. **Provisioning runs** through the existing `scripts/provision_bl_client.py` path, now
   taking `platform` + credentials. The customer sees "Tus agentes empiezan el lunes"
   with the schedule, and gets the same by email.

No human in the loop for a supported platform. An unsupported one (Squarespace, a custom
site) ends on the page with the honest offer: the free-website deal or Site Launch, exactly
what the sales agent says today.

### 4.4 Changes in bl-site-package

Small, and each useful on its own:

1. **`GET /api/agent/v1/manifest`** (auth) returning the manifest above from what the site
   already knows: languages, catalogue present, Turnstile, card, version. The Hermes bl-site
   adapter then stops inferring features from version numbers.
2. **Scoped agent tokens.** A panel section "Agentes conectados" that issues a long-lived
   token per connection, with scopes (`posts`, `pages`, `media`, `redirects`, `products:r`,
   `health`) and a revoke button, signed with a key derived from `jwt_secret` exactly as
   the B2B session is (so it can never act as a panel login). Agents stop holding the owner's
   panel password; a rotated password no longer breaks every agent
   (`tools/bl_site_client.py` re-login logic becomes unnecessary). `RENTAL_AUTOMATION_KEY`
   and the Turnstile bypass go away with it.
3. **"Conectar con BigLobster"** button in that section: the same authorize-and-redirect
   pattern as WordPress (`/panel/authorize?app=BigLobster&success_url=…`), so a bl-site
   customer self-serves exactly like a WordPress one.

None of this changes public HTML, so `single-language-snapshot.test.js` stays green and it
ships to the reference instance first as usual.

### 4.5 Keeping our guarantees on someone else's CMS

| Guarantee today | bl-site | Elsewhere |
|---|---|---|
| Quality gates before publish | in the tool | same: the gates are in `plugins/site/tool.py`, not in the adapter |
| Undo of any agent edit | revisions + panel restore | WordPress: native revisions. Shopify / Wix / Webflow / Ghost: the adapter snapshots the body before every write (`snapshots.py`, in the profile home) and exposes `restore`; the monthly report lists edits with a restore link handled by us |
| No lost concurrent edits (`base_hash`) | site refuses | adapter re-reads and compares a hash before writing (WP `modified_gmt`, Shopify `updatedAt`); not atomic, but the window is milliseconds |
| XSS boundary (`formatContent`) | site sanitizes | the CMS sanitizes (WP kses, Shopify / Ghost their own); our Markdown→HTML converter emits a fixed tag set |
| Credential blast radius | panel password (full admin) | WP app password = that user's role, revocable; OAuth scopes limited to content |
| Closed fix list (Maintenance) | prompt + tool | unchanged |

Content Updater and Translation Reviewer require `revisions` ∈ {native, snapshot}; every
platform in scope meets that.

## 5. Platform matrix

| | bl-site | WordPress | WooCommerce | Shopify | Ghost | Webflow | Wix | Squarespace |
|---|---|---|---|---|---|---|---|---|
| Connect | panel button | app-password redirect | same as WP | OAuth app | paste key | OAuth app | OAuth app | — |
| Posts | ✓ | ✓ | ✓ | ✓ (blog articles) | ✓ | ✓ (CMS collection) | ✓ (Ricos) | no write API |
| Pages | ✓ | ✓ | ✓ | ✓ | ✓ | limited (static pages not via API) | limited | — |
| Media | ✓ | ✓ | ✓ | ✓ (files) | ✓ | ✓ | ✓ | — |
| Redirects | ✓ | plugin-dependent | plugin-dependent | ✓ | — (file-based) | ✓ (site settings) | — | — |
| Products (read) | ✓ | — | ✓ | ✓ | — | ✓ (Ecommerce) | ✓ (Stores) | — |
| Inline SVG | ✓ | only with `unfiltered_html` | same | ✓ | ✓ | ✗ | ✗ | — |
| Hosting/Maintenance SKU | ✓ | checks only | checks only | checks only | checks only | checks only | checks only | checks only |

Each cell marked ✓ outside bl-site and WordPress must be confirmed in that platform's spike
before it is sold; the matrix is the plan, not a promise.

## 6. Which agents work where

| Agent | Needs | bl-site | WP | Shopify | Ghost | Webflow / Wix |
|---|---|---|---|---|---|---|
| Content Gap Hunter | posts, media | ✓ | ✓ | ✓ | ✓ | ✓ |
| SEO/GEO On-Site | pages, posts; redirects optional | ✓ | ✓ (404 fixes only with a redirect plugin) | ✓ | ✓ (no redirects) | partial |
| Content Updater | posts, revisions | ✓ | ✓ | ✓ (snapshot) | ✓ (snapshot) | ✓ (snapshot) |
| Infographic Engineer | posts; inline_svg or media | ✓ | ✓ (SVG, or PNG fallback) | ✓ | ✓ | PNG fallback |
| Product Guide | posts, products:r | ✓ (prices at build) | WooCommerce | ✓ | — | Ecommerce sites |
| Product Sheet Writer | products:w, feed | ✓ | out of scope v1 | out of scope v1 | — | — |
| Social Shorts | posts:r | ✓ | ✓ | ✓ | ✓ | ✓ |
| Translation Reviewer | translations | ✓ | — (WPML/Polylang later) | — | — | — |
| Website Maintenance | health; test_mode | ✓ full | generic checks (uptime, links, TLS, sitemap, JSON-LD), no form/order tests | same | same | same |
| Onboarding Content / Site Launch | bl-site | ✓ | — (they build *our* site) | — | — | — |
| WhatsApp / Chat Assistant | `/api/knowledge` | ✓ | phase 3: knowledge built from sitemap + posts API | same | same | same |

`buy_buttons: "link"` on non-bl platforms: the Product Guide already writes no prices; on
WooCommerce / Shopify the button is a plain «Ver precio y comprar» link, which is what an
old bl-site already falls back to.

## 7. Phases

**Phase 0 — contract and refactor, no behaviour change (≈1 week).**
Move `plugins/bl_site` behind `plugins/site` with the bl-site adapter only; add the
manifest endpoint to bl-site-package; prompts read capabilities instead of versions.
Exit: every live rental (Shoroban, the reference instance) runs a week with identical
output; existing tests green.

**Phase 1 — WordPress, self-serve (≈3 weeks).**
WordPress adapter (posts, pages, media, redirects via the Redirection plugin when detected
(Yoast and Rank Math dropped, §8d), WooCommerce products), Markdown→Gutenberg-safe HTML, snapshot store unused (WP has
revisions). The `/conectar` page with detection, the WP authorize flow and OpenRouter PKCE;
the provisioning webhook accepts `platform`. Scoped agent tokens in bl-site-package.
Exit: three real WordPress sites (one on cheap shared hosting, one WooCommerce, one with a
security plugin) connected by their owners with no help from us, and a month of Gap Hunter +
SEO On-Site + Maintenance on them.

**Phase 2 — Shopify (≈3 weeks, mostly the app).** On hold (§8d): built only once a paying
customer on Shopify arrives.
Shopify Partner app with unlisted distribution first (no App Store review needed to start),
GraphQL Admin adapter, snapshots. Product Guide on Shopify catalogues.

**Phase 3 — the long tail.** On hold under the same rule (§8d). Ghost, Webflow, Wix; generic `/api/knowledge` for the WhatsApp
bot from any sitemap; WPML / Polylang for Translation Reviewer. Only build what customers ask
for. A WordPress *plugin* (option B) only if hosts stripping the Authorization header turn out
to be common, and then as a thin fix, not a second API.

## 8. Decisions (Brais, 2026-12-12)

1. **Publish mode: both.** The customer chooses at connect time between posts going live
   at once and posts waiting as drafts for them to publish. Live stays the default, and
   every existing rental stays live. Built in phase 0 for bl-site (`SITE_PUBLISH_MODE`).
2. **The connect page lives in Hermes**, linked from biglobster: state, secrets and the
   provisioning webhook are already there, and biglobster stays a site with no database.
3. **Same price on every platform.** §6 still decides *which* agents are sold where
   (Website Maintenance includes hosting only on bl-site, and the daily form and order
   tests need bl-site's test mode).
4. ~~**Customers restore agent edits themselves**~~ — withdrawn on 2026-12-15, see §8d
   point 4. Both platforms we sell on already give the customer an undo of their own, and
   any other restore is done by us.

## 8b. Phase 0, as built

Nothing a customer sees changed, on any site.

- **bl-site-package 1.37.0:** `GET /api/agent/v1/manifest` (`src/api/agent.js`,
  authenticated), described in CLAUDE.md. Public HTML untouched
  (`single-language-snapshot.test.js` green).
- **hermes-sandbox:** `tools/site_adapters/` with `base.py` (the contract constants,
  `SITE_PLATFORM`, `SITE_PUBLISH_MODE`), `bl_site.py` (the manifest, with a fallback
  derived from older APIs for sites before 1.37.0) and `detect.py` (URL → platform, for
  the connect page). Every site tool refuses a platform it has no adapter for before
  making any request. `bl_site_publish` gained `action="site_manifest"` and draft mode;
  `provision_bl_client.py` gained `--publish-mode`. Both env keys are unset on every
  existing profile, which means bl-site and live: exactly the behaviour before.
- **Not done in phase 0, on purpose:** the bl-site request code still lives in the
  `bl_site_*` tool modules rather than in the adapter. Moving it is mechanical, and is
  better shaped against a second adapter, so it moves with WordPress in phase 1. No prompt
  was changed yet either; each moves from version checks to capability checks when an
  agent is first sold on a second platform.

## 8c. Phase 1, first slice: WordPress publishing (hermes-sandbox)

Nothing a customer sees changed, on any site; no bl-site-package code changed.

- **Adapter:** `tools/site_adapters/wordpress.py` (REST client, manifest from the
  connected user's capabilities, Markdown renderer) and `wordpress_publish.py` (the
  `bl_site_publish` actions in the bl-site result shape). Signed in with an Application
  Password (`WP_USERNAME` / `WP_APP_PASSWORD`), https only, never sent across a redirect.
- **The XSS boundary moves into Hermes.** On bl-site, `formatContent` sanitises every
  body. WordPress gives an administrator `unfiltered_html`, so Hermes renders the agent's
  Markdown itself with raw HTML escaped and only `http(s)`, `mailto` and `tel` links.
- **Narrower than the plan in §7, on purpose:** posts and media only. Pages are read-only
  (a theme or page builder owns them; a text field written over an Elementor page breaks
  it); an agent rewrites only the posts an agent wrote (`<!-- bl-agent -->`), never the
  owner's; no proposal queue, translations or redirects. The manifest says so, and the tool
  refuses those actions with a message the agent can act on. Redirects via the Redirection
  plugin come with SEO On-Site on WordPress.
- **Agents on WordPress:** Content Gap Hunter only, with its own prompt
  (`gap-hunter/wordpress-gap-hunter.prompt`), whose writing rules a test holds word for
  word to the bl-site one. The site reads it made over the shell are replaced by two new
  read actions, `site_context` (pages, categories, shop categories with real URLs) and
  `search_products` (WooCommerce Store API).
- **Provisioning:** `provision_bl_client.py --platform wordpress --wp-user …
  --wp-app-password …`, which checks the sign-in and the user's role before the profile
  exists. By hand only: the payment webhook takes WordPress orders with the connect page.
- **Still to do in phase 1:** the `/conectar` page (detection, WordPress's authorize-
  application flow, OpenRouter PKCE) and the webhook's `platform`; SEO On-Site and
  Maintenance on WordPress; scoped agent tokens in bl-site-package; moving the bl-site
  request code behind its adapter; the client-facing copy (§9).

## 8d. Scope: bl-site and WordPress only (Brais, 2026-12-15)

1. **No other platform is built until a paying customer arrives with it.** Phase 2
   (Shopify) and phase 3 are on hold. WordPress is about 57 % of the sites with a known
   CMS, against Shopify about 8 %, Wix about 6 % and Squarespace about 3.6 % (W3Techs,
   2026-12-05, as charted by dev.co). A new platform costs one adapter in Hermes; the
   agents and their prompts do not change.
2. **Redirects on WordPress go through the Redirection plugin only.** Yoast's redirects
   are a Premium feature, and neither Yoast nor Rank Math documents an API for creating
   them. Redirection, which has a documented REST API, works alongside both.
3. **When another platform does arrive**, its redirects go through the same
   `bl_site_redirect` with that platform's native write (Shopify's Admin API URL
   redirects, Wix's SEO Redirects API). A platform with no write API (Squarespace's URL
   Mappings) gets a propose mode: the agent sends the customer the lines in the
   platform's own paste format, and the manifest says `redirects: "propose"`. Only a
   CDN in front of the site would be the same everywhere, and it would mean the customer
   moving their DNS to us, which the self-serve connect is meant to avoid.
4. **No customer self-restore of our own** (replaces decision 4 of §8). The customer
   already has an undo on both platforms: WordPress's native revisions in their own
   admin, and on bl-site the panel's history with «Restaurar» (post revisions,
   `src/api/blog.js`). A restore of ours would duplicate those and could put an old
   version back over the customer's own later edits. When an agent's edit has to be
   undone anywhere else, we do it, from the adapter's snapshots once a platform with no
   native revisions is built (§4.5).

## 9. Client-facing impact (when built, not now)

- `hermes-sandbox/voz/agents/biglobster/prompt.md`: the "no WordPress/Wix/Shopify" answer
  changes to the supported list.
- `biglobster/src/stripe.js` confirmation emails: replace "we'll tell you which access" with
  the `/conectar` link; biglobster's agent landing pages gain a "works with" line.
- bl-site-package `INSTRUCCIONES-CLIENTE.md` (and its PDF): the new "Agentes conectados"
  panel section. `/uso-de-ia` is unaffected for bl-site clients.
- `AGENT_RENTAL_SETUP.md` and `ONBOARDING-INTERNO.md`: provisioning is no longer a manual
  step for supported platforms.
