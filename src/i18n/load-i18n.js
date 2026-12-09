import { getConfig, getConfigI18n } from "../db/database.js";
import { resolveLanguages, resolveI18n } from "./languages.js";

const PAGE_TITLE_KEYS = {
  index: "page_index_title",
  quienes: "page_quienes_title",
  servicios: "page_servicios_title",
  contacto: "page_contacto_title",
};

export default function loadI18n() {
  const siteLanguages = getConfig("site_languages") || "";
  const defaultLanguage = getConfig("default_language") || "";
  const { default: def, codes } = resolveLanguages({ siteLanguages, defaultLanguage });

  const translatedTitles = {};
  for (const code of codes) {
    if (code === def) continue;
    translatedTitles[code] = {};
    for (const [key, configKey] of Object.entries(PAGE_TITLE_KEYS)) {
      translatedTitles[code][key] = Boolean(getConfigI18n(configKey, code));
    }
  }

  return resolveI18n({ siteLanguages, defaultLanguage, translatedTitles });
}
