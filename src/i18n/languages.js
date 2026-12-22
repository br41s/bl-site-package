export const SUPPORTED_LANGUAGES = {
  es: { label: "Español", locale: "es-ES", hreflang: "es" },
  de: { label: "Deutsch", locale: "de-DE", hreflang: "de" },
  en: { label: "English", locale: "en-GB", hreflang: "en" },
  fr: { label: "Français", locale: "fr-FR", hreflang: "fr" },
};

export const PAGE_SLUGS = {
  es: {
    quienes: "/quienes-somos",
    servicios: "/servicios",
    contacto: "/contacto",
    blog: "/blog",
    aviso_legal: "/aviso-legal",
    privacidad: "/privacidad",
    cookies: "/cookies",
    uso_ia: "/uso-de-ia",
  },
  de: {
    quienes: "/ueber-uns",
    servicios: "/leistungen",
    contacto: "/kontakt",
    blog: "/blog",
    aviso_legal: "/impressum",
    privacidad: "/datenschutz",
    cookies: "/cookies",
    uso_ia: "/ki-nutzung",
  },
  en: {
    quienes: "/about-us",
    servicios: "/services",
    contacto: "/contact",
    blog: "/blog",
    aviso_legal: "/legal-notice",
    privacidad: "/privacy",
    cookies: "/cookies",
    uso_ia: "/ai-use",
  },
  fr: {
    quienes: "/qui-sommes-nous",
    servicios: "/services",
    contacto: "/contact",
    blog: "/blog",
    aviso_legal: "/mentions-legales",
    privacidad: "/confidentialite",
    cookies: "/cookies",
    uso_ia: "/usage-ia",
  },
};

export function resolveLanguages({ siteLanguages, defaultLanguage } = {}) {
  const def = SUPPORTED_LANGUAGES[defaultLanguage] ? defaultLanguage : "es";
  const raw = String(siteLanguages || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const codes = [];
  const seen = new Set();
  const add = (code) => {
    if (!SUPPORTED_LANGUAGES[code] || seen.has(code)) return;
    seen.add(code);
    codes.push(code);
  };
  add(def);
  for (const code of raw) add(code);
  return { default: def, codes };
}

export function prefixFor(code, defaultCode) {
  return code === defaultCode ? "" : "/" + code;
}

// The public path of a blog post. The build (site/_data/articles.js) and the
// blog API both call this, so the URL the API reports is the one the site serves.
export function blogPostPath(slug, code, defaultCode) {
  return prefixFor(code, defaultCode) + "/blog/" + slug;
}

export function pagePath(key, code, defaultCode) {
  const prefix = prefixFor(code, defaultCode);
  if (key === "index") return prefix + "/";
  if (key === "notfound") return prefix + "/404";
  const slug = PAGE_SLUGS[code]?.[key];
  if (slug) return prefix + slug;
  return prefix + "/" + key;
}

export function pageFile(key, code, defaultCode) {
  const prefix = prefixFor(code, defaultCode);
  if (key === "index") return prefix + "/index.html";
  if (key === "notfound") return prefix + "/404.html";
  const slug = PAGE_SLUGS[code]?.[key];
  return prefix + (slug || "/" + key) + ".html";
}

function langEntry(code, defaultCode) {
  const meta = SUPPORTED_LANGUAGES[code];
  return {
    code,
    prefix: prefixFor(code, defaultCode),
    label: meta.label,
    locale: meta.locale,
    hreflang: meta.hreflang,
    home: pagePath("index", code, defaultCode),
  };
}

export function resolveI18n({ siteLanguages, defaultLanguage, translatedTitles } = {}) {
  const { default: def, codes } = resolveLanguages({ siteLanguages, defaultLanguage });
  const titles = translatedTitles || {};

  // A non-default language is live only when its index title is translated.
  const liveCodes = codes.filter((code) => {
    if (code === def) return true;
    return Boolean(titles[code]?.index);
  });

  const languages = liveCodes.map((code) => langEntry(code, def));

  function listFor(key) {
    return liveCodes
      .filter((code) => {
        if (code === def) return true;
        if (key === "index" || key === "blog" || key === "legal" || key === "notfound") return true;
        // quienes/servicios/contacto: live non-default only if that page's title is translated
        return Boolean(titles[code]?.[key]);
      })
      .map((code) => langEntry(code, def));
  }

  return {
    default: def,
    multi: languages.length > 1,
    languages,
    pages: {
      index: listFor("index"),
      quienes: listFor("quienes"),
      servicios: listFor("servicios"),
      contacto: listFor("contacto"),
      blog: listFor("blog"),
      legal: listFor("legal"),
      notfound: listFor("notfound"),
    },
  };
}
