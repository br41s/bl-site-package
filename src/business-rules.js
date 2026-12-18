import { getConfig } from "./db/database.js";

// The client's own rules for its AI assistant (web chat and phone
// receptionist), written in the panel (Mi sitio → Asistente de IA → Reglas de
// tu asistente) or by Hermes from the connect page with the panel token.
// They are instructions from the business to its own assistant, not site
// content: NOT public (never in PUBLIC_CONFIG_KEYS, never in the public site
// build) and NOT editable by the panel's AI agent (not in KEY_LABELS). The
// central bot (hermes-sandbox scripts/whatsapp-lead-bot/src/rules.js) turns
// them into the prompt text, and GET /api/knowledge serves them as
// `business_rules`.
//
// Limits count code points ([...v].length), so an accent or an emoji is one
// character.
export const BUSINESS_RULES_LIMITS = {
  rules_sells: 500,
  rules_orders_how: 500,
  rules_payment: 300,
  rules_handoff: 500,
  rules_never_promise: 300,
  rules_notes: 1500,
};

const maxChars = (limit) => (v) => typeof v === "string" && [...v].length <= limit;

export const BUSINESS_RULES_VALIDATORS = {
  rules_sells: maxChars(BUSINESS_RULES_LIMITS.rules_sells),
  rules_orders_how: maxChars(BUSINESS_RULES_LIMITS.rules_orders_how),
  rules_payment: maxChars(BUSINESS_RULES_LIMITS.rules_payment),
  rules_handoff: maxChars(BUSINESS_RULES_LIMITS.rules_handoff),
  rules_never_promise: maxChars(BUSINESS_RULES_LIMITS.rules_never_promise),
  rules_notes: maxChars(BUSINESS_RULES_LIMITS.rules_notes),
  rules_takes_orders: (v) => ["", "0", "1"].includes(v),
};

export const BUSINESS_RULES_KEYS = Object.keys(BUSINESS_RULES_VALIDATORS);

// The 400 the write route answers with, so the panel and Hermes say what to fix.
export const BUSINESS_RULES_ERRORS = {
  rules_sells: "«Qué vendes» admite como máximo 500 caracteres",
  rules_orders_how: "«Cómo se hacen los pedidos» admite como máximo 500 caracteres",
  rules_payment: "«Cómo se paga» admite como máximo 300 caracteres",
  rules_handoff: "«Cuándo pasa a una persona» admite como máximo 500 caracteres",
  rules_never_promise: "«Lo que nunca se promete» admite como máximo 300 caracteres",
  rules_notes: "«Notas para el asistente» admite como máximo 1.500 caracteres",
  rules_takes_orders: "Valor no válido para «¿Tomas pedidos?»",
};

// The rules as the bot reads them in GET /api/knowledge, or null when the
// client has filled nothing (the key then stays absent from the payload).
export function buildBusinessRules() {
  const text = (key) => (getConfig(key) || "").trim();
  const rules = {
    sells: text("rules_sells"),
    takes_orders: getConfig("rules_takes_orders") === "1",
    orders_how: text("rules_orders_how"),
    payment: text("rules_payment"),
    handoff: text("rules_handoff"),
    never_promise: text("rules_never_promise"),
    notes: text("rules_notes"),
  };
  const anyText = [
    rules.sells,
    rules.orders_how,
    rules.payment,
    rules.handoff,
    rules.never_promise,
    rules.notes,
  ].some((value) => value !== "");
  return anyText || rules.takes_orders ? rules : null;
}
