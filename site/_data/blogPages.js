import db, { getConfig } from "../../src/db/database.js";
import { prefixFor, resolveLanguages, SUPPORTED_LANGUAGES } from "../../src/i18n/languages.js";
import loadI18n from "../../src/i18n/load-i18n.js";

const PAGE_SIZE = 10;

export default function () {
  const { default: defaultLang } = resolveLanguages({
    siteLanguages: getConfig("site_languages") || "",
    defaultLanguage: getConfig("default_language") || "",
  });
  const i18n = loadI18n();
  const liveLangs = (i18n.languages || []).map((l) => l.code);

  const rows = db
    .prepare("SELECT * FROM articles WHERE status = 'published' ORDER BY created_at DESC")
    .all();

  const chunks = [];
  for (const lang of liveLangs) {
    const posts = rows
      .filter((a) => (a.lang || defaultLang) === lang)
      .map((a) => ({
        ...a,
        lang,
        url: prefixFor(lang, defaultLang) + "/blog/" + a.slug,
        dateEs: new Date(a.created_at).toLocaleDateString("es-ES"),
        dateLocal: new Date(a.created_at).toLocaleDateString(
          (SUPPORTED_LANGUAGES[lang] || SUPPORTED_LANGUAGES[defaultLang]).locale,
        ),
      }));

    if (posts.length === 0) {
      const prefix = prefixFor(lang, defaultLang);
      chunks.push({
        lang,
        posts: [],
        pageNumber: 0,
        pageCount: 1,
        permalink: `${prefix}/blog/index.html`,
        hrefPrevious: null,
        hrefNext: null,
      });
      continue;
    }

    const pageCount = Math.ceil(posts.length / PAGE_SIZE);
    for (let i = 0; i < posts.length; i += PAGE_SIZE) {
      const pageNumber = Math.floor(i / PAGE_SIZE);
      const prefix = prefixFor(lang, defaultLang);
      const hrefPrevious =
        pageNumber === 0
          ? null
          : pageNumber === 1
            ? `${prefix}/blog/`
            : `${prefix}/blog/${pageNumber}/`;
      const hrefNext =
        pageNumber + 1 >= pageCount
          ? null
          : `${prefix}/blog/${pageNumber + 2}/`;
      chunks.push({
        lang,
        posts: posts.slice(i, i + PAGE_SIZE),
        pageNumber,
        pageCount,
        permalink:
          pageNumber === 0
            ? `${prefix}/blog/index.html`
            : `${prefix}/blog/${pageNumber + 1}/index.html`,
        hrefPrevious,
        hrefNext,
      });
    }
  }
  return chunks;
}
