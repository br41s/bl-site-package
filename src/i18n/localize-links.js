// Internal links to the fixed pages, pointed at the language the text is in.
//
// A page or post body links the site's own pages by path (`/contacto`, `/servicios`…). The agents
// and the translator write those paths in whatever language they think of, but each language
// serves its own slugs (PAGE_SLUGS): on a site whose default language is German the contact page
// is `/kontakt`, so a body linking `/contacto` was a 404 (bl-prueba-smart2, 2026-12-21), and a
// translation kept linking the original language's pages. The build rewrites any slug of a fixed
// page, in any language, to the path of the body's own language, or of the default language when
// that page is not built in the body's language. Paths that already point at the right page, and
// every other link, are left byte for byte: a single-language Spanish site sees no change.
import { PAGE_SLUGS, SUPPORTED_LANGUAGES, pagePath } from "./languages.js";
import { isSameSiteUrl } from "../content/same-site.js";

// Which i18n.pages list says whether a page key is built in a language.
const LIST_OF = {
  quienes: "quienes", servicios: "servicios", contacto: "contacto", blog: "blog",
  aviso_legal: "legal", privacidad: "legal", cookies: "legal", uso_ia: "legal",
};

// "/<slug>" and "/<code>/<slug>" for every language and code -> the page key.
function slugIndex() {
  const index = new Map();
  const codes = Object.keys(SUPPORTED_LANGUAGES);
  for (const slugs of Object.values(PAGE_SLUGS)) {
    for (const [key, slug] of Object.entries(slugs)) {
      if (!LIST_OF[key]) continue;
      index.set(slug, key);
      for (const code of codes) index.set("/" + code + slug, key);
    }
  }
  return index;
}

const INDEX = slugIndex();
const HREF = /(\bhref=")(\/[^"?#]*?)(\/?)([?#][^"]*)?"/g;

function liveIn(i18n, key, code) {
  return (i18n?.pages?.[LIST_OF[key]] || []).some((l) => l.code === code);
}

/**
 * `html` with every link to a fixed page pointed at `lang`'s path for it (`i18n` as loadI18n
 * returns it). Only `href="/…"` attributes the sanitizer already produced are touched.
 */
export function localizeLinks(html, lang, i18n) {
  if (!html || !i18n) return html;
  return String(html).replace(HREF, (match, attr, path, slash, rest) => {
    const target = targetFor(path, lang, i18n);
    if (target === null) return match;
    return `${attr}${target}${rest || ""}"`;
  });
}

// The page path `path` should be in `lang`, or null when it is not a fixed page or already right.
function targetFor(path, lang, i18n) {
  const key = INDEX.get(path);
  if (!key) return null;
  const def = i18n.default;
  const code = liveIn(i18n, key, lang) ? lang : def;
  const target = pagePath(key, code, def);
  return target === path ? null : target;
}

const PATH = /^(\/[^?#]*?)(\/?)([?#].*)?$/;

/**
 * One site-relative URL (a post's `cta_url`) pointed at `lang`'s path for the fixed page it names,
 * by the same rule as `localizeLinks`. Anything else, absolute URLs included, comes back unchanged.
 */
export function localizePath(url, lang, i18n, siteUrl) {
  if (!url || !i18n || typeof url !== "string" || url.startsWith("//")) return url;
  // The Site Launch agent stores a CTA as an absolute URL on the site's own host
  // (https://<site>/contacto): read it by its path, and answer the localized path.
  let path = url;
  if (siteUrl && /^https?:\/\//i.test(url) && isSameSiteUrl(url, siteUrl)) {
    try {
      const u = new URL(url);
      path = u.pathname + u.search + u.hash;
    } catch {
      return url;
    }
  }
  const m = PATH.exec(path);
  if (!m) return url;
  const target = targetFor(m[1], lang, i18n);
  return target === null ? url : target + (m[3] || "");
}
