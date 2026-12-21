import { getConfig, getConfigI18n, PUBLIC_CONFIG_KEYS, TRANSLATABLE_CONFIG_KEYS } from "../db/database.js";
import { formatContent } from "../content/format-content.js";
import { renderFaqAccordions } from "../content/faq-accordion.js";
import { parseServiciosBlocks, anchorSections } from "../content/servicios-blocks.js";
import { splitCards } from "../content/content-cards.js";
import { buildLocalBusinessLd, buildFaqLd } from "../content/structured-data.js";
import { parseShippingZones } from "../shipping.js";
import { shopPaymentLine, shopHeroLine } from "../content/shop-lines.js";
import { canMailVisitors } from "../mail/mailer.js";
import { isMoneiConfigured } from "../monei-config.js";
import { getTurnstileSettings } from "../turnstile.js";
import { getChatWidgetSettings } from "../chat-widget.js";
import {
  CONTACT_RETENTION_MONTHS,
  ORDER_RETENTION_YEARS,
} from "../privacy/retention-periods.js";
import loadI18n from "./load-i18n.js";
import { localizeLinks } from "./localize-links.js";
import { pagePath, SUPPORTED_LANGUAGES } from "./languages.js";
import { stringsFor } from "./strings/index.js";
import { normalizeLayout, LAYOUTS } from "../content/layouts.js";

// Builds the Eleventy global data for one language. The default-language view
// is what the single-language/catalogue pages still read as `site`.
export function buildSite(lang) {
  const i18n = loadI18n();
  const def = i18n.default;
  const config = { year: new Date().getFullYear() };
  for (const k of PUBLIC_CONFIG_KEYS) config[k] = getConfig(k) || "";
  // The widget's key as the server resolves it (src/turnstile.js: env wins over the panel). Reading
  // only the panel's value left a site whose keys are env vars (every Site Launch instance) with a
  // contact page that rendered no widget while /api/contact required its token.
  config.turnstile_site_key = getTurnstileSettings().siteKey;
  // Same rule for the chat widget (src/chat-widget.js): base.njk renders it,
  // and the legal pages describe it, only when both values are set.
  const chat = getChatWidgetSettings();
  config.chat_widget_base_url = chat.baseUrl;
  config.chat_widget_website_token = chat.websiteToken;
  // Non-default languages read translatable fields from config_i18n; missing
  // translations stay empty (no fallback to the default language's text).
  if (lang !== def) {
    for (const k of TRANSLATABLE_CONFIG_KEYS) {
      config[k] = getConfigI18n(k, lang) || "";
    }
  }
  // Markdown-rendered variants for the long-form body fields. Templates output
  // these with `| safe` (already sanitized) instead of the raw text, so the
  // agent can write structured content (headings, lists, bold, links) and pages
  // render enriched — not one flat paragraph. Plain-text values render unchanged
  // (see formatContent). The raw fields stay for the hero blurb and SEO meta.
  config.page_index_body_html = formatContent(config.page_index_body);
  config.page_quienes_desc_html = formatContent(config.page_quienes_desc);
  config.page_servicios_desc_html = formatContent(config.page_servicios_desc);
  config.page_contacto_desc_html = formatContent(config.page_contacto_desc);
  // Links to the fixed pages, in this language's slugs (src/i18n/localize-links.js).
  for (const k of ["index_body", "quienes_desc", "servicios_desc", "contacto_desc"]) {
    config[`page_${k}_html`] = localizeLinks(config[`page_${k}_html`], lang, i18n);
  }
  // Optional blocks above the Servicios body (src/content/servicios-blocks.js).
  // Anchors go on the sanitized HTML before any Cálida transform, and only when
  // an overview is configured, so every other deploy's HTML is untouched.
  config.servicios_blocks_data = parseServiciosBlocks(config.servicios_blocks);
  config.servicios_overview = [];
  if (config.servicios_blocks_data?.overview) {
    const a = anchorSections(config.page_servicios_desc_html, config.servicios_blocks_data.overview);
    config.page_servicios_desc_html = a.html;
    config.servicios_overview = a.items;
  }
  // site_url env override (SITE_URL) mirrors the runtime pattern used for
  // secrets like PANEL_PASSWORD; trailing slashes are stripped so templates
  // can concatenate absolute URLs without doubling the separator.
  config.site_url = (process.env.SITE_URL || config.site_url || "").replace(/\/+$/, "");
  // The look of the site (DESIGN.md §2). `calida` keeps its boolean for the
  // templates that still branch on it; `shaped` gates the content transforms
  // shared by every non-clasico layout.
  config.layout = normalizeLayout(config.site_style);
  config.layoutInfo = LAYOUTS[config.layout];
  config.calida = config.layout === "calida";
  config.shaped = config.layout !== "clasico";
  // Content-shaped sections (DESIGN.md §5.5, §5.8, slice 2): build-time
  // transforms over the sanitized HTML above, never over the Markdown, so
  // formatContent stays the only XSS boundary. Only for shaped layouts —
  // Clásico keeps the HTML byte for byte, so a release never changes a live
  // site's look. FAQ blocks first, so their ### questions are inside <details>
  // before the ### blocks of Servicios and Quiénes somos become cards. The
  // FAQPage data of a page rides with its accordions (same block, same gate),
  // keyed by the template's navActive for base.njk to emit.
  if (config.shaped) {
    for (const k of ["index_body", "quienes_desc", "servicios_desc", "contacto_desc"]) {
      config[`page_${k}_html`] = renderFaqAccordions(config[`page_${k}_html`]);
    }
    config.page_servicios_cards = splitCards(config.page_servicios_desc_html);
    config.page_quienes_cards = splitCards(config.page_quienes_desc_html);
    config.page_faq_ld = {
      index: buildFaqLd(config.page_index_body),
      quienes: buildFaqLd(config.page_quienes_desc),
      servicios: buildFaqLd(config.page_servicios_desc),
      contacto: buildFaqLd(config.page_contacto_desc),
    };
  }
  // Hero highlights (DESIGN.md §5.2): one per line, at most three, trimmed.
  config.highlights = String(config.page_index_highlights || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
  // Staging (X-Robots-Tag noindex in src/server.js) gates whether SEO
  // artifacts advertise the site — robots.txt/sitemap.xml consult this.
  config.staging = process.env.STAGING === "true";
  // LocalBusiness/Store JSON-LD emitted in the site <head> on every page (see
  // _includes/base.njk). Built after site_url/logo_ext are resolved above so
  // absolute url/image and the geo/address gating use the final values. Null
  // when there isn't enough business data — the template then emits nothing.
  config.local_business_ld = buildLocalBusinessLd(config);
  // Whether the site mails visitors (its own SMTP; never the pool's relay, see
  // canMailVisitors). The order summary and the contact form's copy are only
  // emailed when it can (src/api/reservations.js,
  // src/api/contact.js), so the legal pages may only promise them then. A
  // boolean, never the SMTP settings themselves (those are secrets).
  config.mail_configured = canMailVisitors();
  // Whether the checkout offers card payment through MONEI (MONEI_API_KEY in the
  // environment and an https site_url). The terms, privacy and cookies pages say
  // the site takes no card payments unless this is true, so they read it here.
  // A boolean, never the key. It is read at build time: changing MONEI_API_KEY
  // needs a restart, which rebuilds the site (buildOnStartup).
  config.card_payments = isMoneiConfigured();
  // Zones the cart offers (src/shipping.js); [] = no selector.
  config.shipping_zones_list = parseShippingZones(config.shipping_zones);
  // How a catalogue order is paid and delivered: one short line for the meta
  // descriptions, one for the catalogue hero subtitle. Same rule as
  // paymentInstructions in src/api/reservations.js: with an IBAN, retail orders
  // are paid by transfer before they are prepared. "Sin pago por adelantado"
  // was said here before the transfer flow existed, and contradicted it.
  config.shop_payment_line = shopPaymentLine({
    bankIban: config.bank_iban,
    cardPayments: config.card_payments,
  });
  config.shop_hero_line = shopHeroLine({
    bankIban: config.bank_iban,
    cardPayments: config.card_payments,
    zones: config.shipping_zones_list,
  });
  // The privacy policy states the periods the purge enforces
  // (src/privacy/retention.js), read from the same constants.
  config.retention = {
    contactMonths: CONTACT_RETENTION_MONTHS,
    orderYears: ORDER_RETENTION_YEARS,
  };

  // Language and localized paths for this build of the site. `paths` lists the
  // pages that are actually built for this language (quienes/servicios/contacto
  // may be absent for a non-default language until translated); legal and blog
  // are always set.
  const pageBuilt = (key) => (i18n.pages[key] || []).some((l) => l.code === lang);
  config.lang = lang;
  config.locale = (SUPPORTED_LANGUAGES[lang] || SUPPORTED_LANGUAGES.es).locale;
  config.t = stringsFor(lang);
  config.paths = {
    index: pageBuilt("index") ? pagePath("index", lang, def) : "",
    quienes: pageBuilt("quienes") ? pagePath("quienes", lang, def) : "",
    servicios: pageBuilt("servicios") ? pagePath("servicios", lang, def) : "",
    contacto: pageBuilt("contacto") ? pagePath("contacto", lang, def) : "",
    blog: pagePath("blog", lang, def),
    aviso_legal: pagePath("aviso_legal", lang, def),
    privacidad: pagePath("privacidad", lang, def),
    cookies: pagePath("cookies", lang, def),
    uso_ia: pagePath("uso_ia", lang, def),
    notfound: pageBuilt("notfound") ? pagePath("notfound", lang, def) : "",
  };
  return config;
}
