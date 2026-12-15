import { getConfig } from "./db/database.js";

// The AI assistant's web-chat widget (Chatwoot). Two config keys, set in the
// panel (Mi sitio → Asistente de IA) or by Hermes through POST /api/site/texts
// with the panel token, or by env vars, which win: the same rule and shape as
// src/turnstile.js. Both set = the widget renders on every public page
// (base.njk) and the origin enters the CSP header (src/csp.js); either empty =
// no widget.
//
// Both values are interpolated into every page's HTML and the URL also into
// the CSP header, so they are checked on write and env values here: an origin
// only (https, no path or query), and Chatwoot's website token, alphanumeric.
export const CHAT_WIDGET_VALIDATORS = {
  chat_widget_base_url: (v) => typeof v === "string" && (v === "" || /^https:\/\/[a-z0-9.-]+(:[0-9]{2,5})?$/i.test(v)),
  chat_widget_website_token: (v) => typeof v === "string" && (v === "" || /^[A-Za-z0-9]{10,64}$/.test(v)),
};

export const CHAT_WIDGET_KEYS = Object.keys(CHAT_WIDGET_VALIDATORS);

// The 400 the write route answers with, so the panel and Hermes say what to fix.
export const CHAT_WIDGET_ERRORS = {
  chat_widget_base_url: "La dirección del chat debe ser https://dominio, sin ruta ni parámetros",
  chat_widget_website_token: "El token del chat debe tener entre 10 y 64 letras o números",
};

// An env value is never checked by the write route, so it is checked here; a
// malformed one counts as unset (and says so once) rather than reaching the
// page or the CSP header.
const warned = new Set();
function fromEnv(name, key) {
  const v = process.env[name];
  if (!v) return "";
  if (CHAT_WIDGET_VALIDATORS[key](v)) return v;
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(`[chat-widget] ${name} no es válido; se ignora`);
  }
  return "";
}

export function getChatWidgetSettings() {
  return {
    baseUrl: fromEnv("CHAT_WIDGET_BASE_URL", "chat_widget_base_url") || getConfig("chat_widget_base_url") || "",
    websiteToken:
      fromEnv("CHAT_WIDGET_WEBSITE_TOKEN", "chat_widget_website_token") || getConfig("chat_widget_website_token") || "",
  };
}

export function isChatWidgetConfigured(settings = getChatWidgetSettings()) {
  return !!(settings.baseUrl && settings.websiteToken);
}
