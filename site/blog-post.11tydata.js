export default {
  eleventyComputed: {
    site: (data) => data.sites[data.post.lang],
    alternates: (data) => data.post.alternates || [],
  },
};
