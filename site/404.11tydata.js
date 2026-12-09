import { localizedPage } from "../src/i18n/page-data.js";

const base = localizedPage("notfound");

export default {
  ...base,
  eleventyComputed: {
    ...base.eleventyComputed,
    title: (data) => data.site.t.notfound_title,
    description: (data) => data.site.t.notfound_desc,
  },
};
