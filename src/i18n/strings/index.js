import es from "./es.js";
import de from "./de.js";
import en from "./en.js";

export const STRINGS = { es, de, en };

export function stringsFor(code) {
  return STRINGS[code] || STRINGS.es;
}
