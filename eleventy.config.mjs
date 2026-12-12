// bl-site-package — Eleventy config
// Input: site/ (Nunjucks templates). Data: site/_data/* reads live SQLite
// content at build time (config table + articles), not static files — the
// customer panel/chat agent still writes to the DB; every write schedules a
// rebuild (see src/build/rebuild.js) so this stays in sync.
// Output: _site/ (served by Express via express.static, see src/server.js) —
// a symlink to the build slot src/build/rebuild.js last completed.

import tableScroll from "./lib/table-scroll.mjs";
import { renderAccentWord, stripAccentWord } from "./src/content/accent-word.js";
import { pagePath } from "./src/i18n/languages.js";
import { stringsFor } from "./src/i18n/strings/index.js";

export default function (eleventyConfig) {
  // Envuelve cada <table> en un contenedor con scroll propio. Una tabla no
  // baja de su min-content, asi que una tabla ancha en el cuerpo de un
  // articulo empujaba el documento entero fuera de la pantalla en movil. El
  // cuerpo es HTML de cliente que sale de la DB, asi que este es el unico
  // sitio donde se puede corregir. Ver la cabecera de lib/table-scroll.mjs.
  eleventyConfig.addPlugin(tableScroll);

  eleventyConfig.addPassthroughCopy({ "web/style.css": "style.css" });
  // The Cálida style (DESIGN.md) lives in its own sheet, linked by base.njk
  // only when site_style is "calida", so the original look's CSS is untouched.
  eleventyConfig.addPassthroughCopy({ "web/style-calida.css": "style-calida.css" });
  // The other named layouts (DESIGN.md) ship as empty shells until their own
  // change fills them; copied so the build serves them when a layout selects them.
  eleventyConfig.addPassthroughCopy({ "web/style-editorial.css": "style-editorial.css" });
  eleventyConfig.addPassthroughCopy({ "web/style-studio.css": "style-studio.css" });
  eleventyConfig.addPassthroughCopy({ "web/style-despacho.css": "style-despacho.css" });
  // The not-found page's own sheet (site/404.njk links it through base.njk's
  // pageStylesheet), kept out of style.css so no other page's bytes change.
  eleventyConfig.addPassthroughCopy({ "web/404.css": "404.css" });
  eleventyConfig.addPassthroughCopy({ "web/site.js": "site.js" });
  eleventyConfig.addPassthroughCopy({ "web/cart.js": "cart.js" });
  eleventyConfig.addPassthroughCopy({ "web/postal-region.js": "postal-region.js" });
  // The homepage game, file by file: web/game/ holds no tests today, but a
  // directory copy would ship one the moment someone added it there.
  eleventyConfig.addPassthroughCopy({ "web/game/rules.js": "game/rules.js" });
  eleventyConfig.addPassthroughCopy({ "web/game/traffic.js": "game/traffic.js" });
  eleventyConfig.addPassthroughCopy({ "web/game/hero-game.js": "game/hero-game.js" });
  eleventyConfig.addPassthroughCopy({ "web/img": "img" });
  eleventyConfig.addPassthroughCopy({ "web/fonts": "fonts" });

  // Builds an absolute canonical URL from a page path and the configured
  // site_url. Normalizes the served form (drops "index.html" and the ".html"
  // extension) so canonical/og:url/sitemap all agree on one clean URL and
  // duplicate-content dilution between /x and /x.html is avoided. Returns the
  // bare path when no base is configured (site_url unset).
  eleventyConfig.addFilter("absoluteUrl", (path, base) => {
    const clean = String(path).replace(/index\.html$/, "").replace(/\.html$/, "");
    if (!base) return clean;
    return String(base).replace(/\/+$/, "") + clean;
  });

  // Serializes a JSON-LD object for a <script type="application/ld+json"> block.
  // Escapes "<" as < so a stray "</script>" (or any "<") inside a value
  // can't break out of the script element — the standard XSS-safe way to inline
  // JSON in HTML. Templates emit `{{ obj | jsonLd | safe }}`.
  eleventyConfig.addFilter("jsonLd", (obj) =>
    JSON.stringify(obj).replace(/</g, "\\u003c"),
  );

  // Page titles: `*word*` marks the accent word (src/content/accent-word.js).
  // Headings render it with `| accentWord | safe` (the filter escapes the
  // rest); <title>, meta and anything plain-text use `| plainTitle`.
  eleventyConfig.addFilter("accentWord", (text) => renderAccentWord(text));
  eleventyConfig.addFilter("plainTitle", (text) => stripAccentWord(text));

  // The first paragraph of a rendered page body, for the home page's
  // «Quiénes somos» teaser. Empty when the body has no <p> at all.
  eleventyConfig.addFilter("firstParagraph", (html) => {
    const m = /<p\b[^>]*>[\s\S]*?<\/p>/i.exec(String(html ?? ""));
    return m ? m[0] : "";
  });

  // Filter a list of items to those whose lang matches (for multi-language lists).
  eleventyConfig.addFilter("byLang", (list, code) =>
    (Array.isArray(list) ? list : []).filter((item) => item && item.lang === code),
  );

  // Pick the URL of one language from an alternates array (empty when absent).
  eleventyConfig.addFilter("alternateUrl", (alternates, code) => {
    if (!Array.isArray(alternates)) return "";
    const hit = alternates.find((a) => a && a.code === code);
    return hit ? hit.url : "";
  });

  // Localized URL of a named page for a given language (used by legal-page
  // translation notices to link to the Spanish canonical version).
  eleventyConfig.addFilter("pageUrl", (key, code, defaultCode) =>
    pagePath(key, code, defaultCode),
  );

  // Notice on a legal page that is not in the site's default language: the
  // default language's text is the binding one, so it is pointed to. The
  // wording is in src/i18n/strings ({href} = the default-language page,
  // {language} = its name in this page's language); "" on the default
  // language's own page, or when the default is not live.
  eleventyConfig.addFilter("legalNotice", (pages, lang, key, defaultCode) => {
    if (lang === defaultCode || !Array.isArray(pages) || !pages.some((l) => l && l.code === defaultCode)) return "";
    const s = stringsFor(lang);
    return (s.legal_translation_note || "")
      .replace("{href}", pagePath(key, defaultCode, defaultCode))
      .replace("{language}", s[`legal_language_${defaultCode}`] || defaultCode);
  });

  // No dir.output on purpose. A value here overrides the output directory a
  // programmatic caller passes to `new Eleventy(input, output)`, and
  // src/build/rebuild.js builds each run into its own directory
  // (_site.<pid>.<time>) that it then points _site at. Left unset, the CLI
  // (`npm run build`) falls back to Eleventy's default of _site — the same
  // directory as before.
  return {
    dir: {
      input: "site",
      includes: "_includes",
      data: "_data",
    },
  };
}
