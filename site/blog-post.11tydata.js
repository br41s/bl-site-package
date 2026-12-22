export default {
  eleventyComputed: {
    site: (data) => data.sites[data.post.lang],
    alternates: (data) => data.post.alternates || [],
    // Hidden from Google (panel → Blog): base.njk adds the googlebot tag and
    // drops hreflang, sitemap.njk leaves the page out.
    googleNoindex: (data) => Boolean(data.post.google_noindex),
  },
};
