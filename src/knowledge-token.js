import { getConfig } from "./db/database.js";

// The Bearer token the central assistant presents on GET /api/knowledge.
// Hermes makes one per site and saves it through POST /api/site/texts with the
// panel token; a KNOWLEDGE_API_TOKEN in the environment wins, like the chat
// widget's keys (src/chat-widget.js). Neither set = the route answers 404.
//
// Write-only: it is not in PUBLIC_CONFIG_KEYS and GET /api/site/config never
// returns it, not even with a panel session. No page reads it: no rebuild.
export const KNOWLEDGE_TOKEN_KEY = "knowledge_api_token";

export const KNOWLEDGE_TOKEN_ERROR = "La clave de lectura del asistente debe tener entre 32 y 128 letras, números, guiones o guiones bajos";

export function isValidKnowledgeToken(v) {
  return typeof v === "string" && (v === "" || /^[A-Za-z0-9_-]{32,128}$/.test(v));
}

export function getKnowledgeToken() {
  return (process.env.KNOWLEDGE_API_TOKEN || "").trim() || getConfig(KNOWLEDGE_TOKEN_KEY) || "";
}
