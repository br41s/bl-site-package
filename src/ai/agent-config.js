import { getConfig } from "../db/database.js";

// Paid by default (the client's own OpenRouter credit, a few cents per article).
// Do not change without an explicit decision: it changes the unit economics of
// every deployment.
export const DEFAULT_AGENT_MODEL = "openai/gpt-oss-120b";

// The env var wins so a deploy can override the key without touching config;
// an empty string counts as absent, never as a key.
export function getAgentApiKey() {
  const key =
    process.env.OPENROUTER_API_KEY?.trim() ||
    getConfig("openrouter_api_key")?.trim();
  return key || null;
}

// The model saved in the panel, unless it is empty or the literal "null" the
// old setup wrote.
export function getAgentModel() {
  const model = getConfig("ai_model")?.trim();
  return model && model !== "null" ? model : DEFAULT_AGENT_MODEL;
}
