import es from "./es.js";
import de from "./de.js";
import en from "./en.js";
import fr from "./fr.js";

export const STRINGS = { es, de, en, fr };

export function stringsFor(code) {
  return STRINGS[code] || STRINGS.es;
}
