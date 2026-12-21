// What the customer has contracted, for the panel's «Mi servicio» tab.
//
// The site cannot know it on its own: the order lives with BigLobster. Hermes
// writes it once the order is set up (the connect page, after provisioning),
// through POST /api/site/texts with the panel token, as one JSON value:
//
//   {"billing": "annual" | "monthly" | "",
//    "website": true,
//    "agents": [{"key": "maintenance", "name": "Website Maintenance"}, …]}
//
// Panel-only: never public (not in PUBLIC_CONFIG_KEYS, never built into a
// page), returned by GET /api/site/config only with a panel session, and not
// editable by the panel's AI agent (not in KEY_LABELS). Writing it schedules
// no rebuild, since no built page reads it. The panel renders every string
// with textContent. With the key unset, «Mi servicio» lists only what every
// site has and names no plan.

export const SERVICE_PLAN_KEY = "service_plan";

export const BILLING_VALUES = ["", "annual", "monthly"];
export const MAX_AGENTS = 20;
const MAX_NAME = 80;
const KEY_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
const ALLOWED_FIELDS = new Set(["billing", "website", "agents"]);
const AGENT_FIELDS = new Set(["key", "name"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidAgent(agent) {
  if (!isPlainObject(agent)) return false;
  if (Object.keys(agent).some((field) => !AGENT_FIELDS.has(field))) return false;
  const { key, name } = agent;
  if (typeof name !== "string" || !name.trim() || [...name].length > MAX_NAME) return false;
  // Control characters have no place in a label.
  if (/[\u0000-\u001f\u007f]/.test(name)) return false;
  if (key !== undefined && (typeof key !== "string" || !KEY_RE.test(key))) return false;
  return true;
}

// "" clears it; anything else must be the JSON above, with nothing extra.
export function isValidServicePlan(value) {
  if (value === "") return true;
  if (typeof value !== "string" || value.length > 8000) return false;
  let plan;
  try {
    plan = JSON.parse(value);
  } catch {
    return false;
  }
  if (!isPlainObject(plan)) return false;
  if (Object.keys(plan).some((field) => !ALLOWED_FIELDS.has(field))) return false;
  if (plan.billing !== undefined && !BILLING_VALUES.includes(plan.billing)) return false;
  if (plan.website !== undefined && typeof plan.website !== "boolean") return false;
  if (plan.agents !== undefined) {
    if (!Array.isArray(plan.agents) || plan.agents.length > MAX_AGENTS) return false;
    if (!plan.agents.every(isValidAgent)) return false;
  }
  return true;
}

export const SERVICE_PLAN_ERROR = "Valor no válido para service_plan";
