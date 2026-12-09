import { pagePath } from "../src/i18n/languages.js";

export default {
  eleventyComputed: {
    site: (data) => data.sites[data.chunk.lang],
    title: (data) => {
      const site = data.sites[data.chunk.lang];
      const t = site.t || {};
      const base = site.page_blog_title || t.blog_title || "Blog";
      if (data.chunk.pageNumber > 0) {
        const suffix = (t.blog_page_suffix || "(page {n})").replace("{n}", String(data.chunk.pageNumber + 1));
        return `${base} ${suffix}`;
      }
      return base;
    },
    alternates: (data) => {
      if (data.chunk.pageNumber > 0) return [];
      const i18n = data.i18n || {};
      const langs = (i18n.languages || []);
      return langs.map((l) => ({
        code: l.code,
        hreflang: l.hreflang,
        url: pagePath("blog", l.code, i18n.default) + "/",
      }));
    },
  },
};
