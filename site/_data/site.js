import { buildSite } from "../../src/i18n/build-site.js";
import loadI18n from "../../src/i18n/load-i18n.js";

// Eleventy global data for the default language (single-language/catalogue
// pages still read `site`). buildSite lives in src/i18n/build-site.js so this
// data file keeps a single default export (Eleventy 3.1.x uses the module
// namespace when named exports are present, which would break data loading).
const siteData = function () {
  return buildSite(loadI18n().default);
};

export default siteData;
