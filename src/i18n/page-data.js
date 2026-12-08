import { pageFile, pagePath } from "./languages.js";

export function localizedPage(key, listKey = key) {
  return {
    eleventyComputed: {
      site: (data) => data.sites[data.language.code],
      permalink: (data) => pageFile(key, data.language.code, data.i18n.default),
      alternates: (data) => {
        if (key === "notfound") return [];
        const list = (data.i18n.pages && data.i18n.pages[listKey]) || [];
        return list.map((l) => ({
          code: l.code,
          hreflang: l.hreflang,
          url: pagePath(key, l.code, data.i18n.default),
        }));
      },
    },
  };
}
