import { buildSite } from "../../src/i18n/build-site.js";
import loadI18n from "../../src/i18n/load-i18n.js";

export default function () {
  const i18n = loadI18n();
  const sites = {};
  for (const lang of i18n.languages) {
    sites[lang.code] = buildSite(lang.code);
  }
  return sites;
}
