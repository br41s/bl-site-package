import { TRANSLATABLE_CONFIG_KEYS } from "../db/database.js";
import { SUPPORTED_LANGUAGES } from "../i18n/languages.js";

// The FAQ heading convention the content agents follow, per language. The
// translation prompt keeps it in sync; structured-data.js recognises them all.
export const FAQ_HEADINGS = {
  es: "Preguntas frecuentes",
  de: "Häufige Fragen",
  en: "Frequently asked questions",
  fr: "Questions fréquentes",
};

// Page texts an agent may have translated: every translatable key except the
// three that are not page prose (the sector chip, the opening-hours line and
// the Servicios blocks are content in their own right, not prose to rewrite).
export const TRANSLATABLE_TEXT_KEYS = TRANSLATABLE_CONFIG_KEYS.filter(
  (key) => !["sector", "biz_hours", "servicios_blocks"].includes(key),
);

// The same deadline the chat agent puts on a single upstream attempt.
export const TRANSLATE_TIMEOUT_MS = 120_000;

function isTimeoutError(err) {
  if (!err) return false;
  return err.name === "TimeoutError" || err.name === "AbortError";
}

function buildSystemPrompt(from, to) {
  const fromLabel = SUPPORTED_LANGUAGES[from]?.label || from;
  const toLabel = SUPPORTED_LANGUAGES[to]?.label || to;
  const fromFaq = FAQ_HEADINGS[from] || FAQ_HEADINGS.es;
  const toFaq = FAQ_HEADINGS[to] || toLabel;

  return `You translate the website of a business from ${fromLabel} to ${toLabel}.

1. Translate from ${fromLabel} to ${toLabel} for the website of a business; write it as a native ${toLabel} writer would, not word for word: no calques, no false friends, idioms replaced by natural equivalents, sentences restructured where the original order reads foreign.
2. Never add, remove or change facts, numbers, prices, dates, names or claims. Never convert a currency or a unit.
3. Company, brand and product names stay as they are.
4. Keep every Markdown and HTML structure exactly: same heading levels, lists, tables, line breaks between blocks; every tag and attribute unchanged. Translate only the text a reader sees and the values of alt and title attributes. Never change anything inside href, src or class, and keep every link and image, including links with class="guide-buy".
5. A heading whose text is "${fromFaq}" becomes exactly "${toFaq}" at the same level; its questions stay ### headings with their answers below them.
6. A word wrapped in single asterisks (*word*) in a title marks the highlighted word: keep exactly one pair of asterisks around the equivalent translated word.
7. Output format: answer ONLY with the fields, each introduced by a line <<<key>>> followed by its translated value, then a final line <<<END>>>. Nothing before the first marker, nothing after <<<END>>>, no code fences, no commentary.`;
}

function formatFields(fields) {
  const parts = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(`<<<${key}>>>\n${value}`);
  }
  parts.push("<<<END>>>");
  return parts.join("\n");
}

// Strip a code fence wrapping the whole answer, which some models add even
// when told not to.
function stripFence(text) {
  let out = text.trim();
  if (/^```/.test(out)) {
    out = out.replace(/^```[^\n]*\r?\n?/, "");
    out = out.replace(/\r?\n?```\s*$/, "");
  }
  return out.trim();
}

// Every requested key must come back non-empty, or the whole answer is
// unusable: a post missing its body is worse than no post at all.
function parseAnswer(raw, keys) {
  const text = stripFence(String(raw));
  const markers = [...text.matchAll(/<<<([A-Za-z0-9_]+)>>>/g)];
  const found = {};
  for (let i = 0; i < markers.length; i++) {
    const key = markers[i][1];
    const start = markers[i].index + markers[i][0].length;
    const end = i + 1 < markers.length ? markers[i + 1].index : text.length;
    found[key] = text.slice(start, end).trim();
  }

  const out = {};
  for (const key of keys) {
    if (!found[key]) return null;
    out[key] = found[key];
  }
  return out;
}

// Translate one object of field -> text in a single OpenRouter call. Pure
// apart from fetch: it never throws, never logs and never touches the DB.
// OpenRouter's error message, short; "" when the body has none. Never the request (it holds the key).
async function upstreamMessage(response) {
  try {
    const body = JSON.parse(await response.text());
    const msg = body?.error?.message;
    return typeof msg === "string" ? msg.slice(0, 300) : "";
  } catch {
    return "";
  }
}

export async function translateFields({
  fields,
  from,
  to,
  apiKey,
  model,
  timeoutMs = TRANSLATE_TIMEOUT_MS,
}) {
  const source = fields && typeof fields === "object" ? fields : {};
  const requested = {};
  const unchanged = {};
  for (const [key, value] of Object.entries(source)) {
    const text = value === null || value === undefined ? "" : String(value);
    if (text.trim() === "") unchanged[key] = "";
    else requested[key] = text;
  }

  const keys = Object.keys(requested);
  if (!keys.length) return { ok: true, fields: unchanged };

  let response;
  try {
    response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://github.com/braisntext/bl-site-package",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: buildSystemPrompt(from, to) },
          { role: "user", content: formatFields(requested) },
        ],
        max_tokens: 16000,
        reasoning: { effort: "low" },
      }),
    });
  } catch (err) {
    return { ok: false, error: isTimeoutError(err) ? "timeout" : "network_error" };
  }

  if (!response.ok) {
    // OpenRouter's own words say why («Workspace daily budget … exceeded», «prohibited due to a
    // violation of provider Terms Of Service»): without them a refused model reads like an outage.
    const detail = await upstreamMessage(response);
    return { ok: false, error: `upstream_${response.status}`, ...(detail ? { detail } : {}) };
  }

  let data;
  try {
    const rawBody = await response.text();
    data = rawBody ? JSON.parse(rawBody) : {};
  } catch (err) {
    return { ok: false, error: isTimeoutError(err) ? "timeout" : "network_error" };
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") return { ok: false, error: "empty_reply" };

  const parsed = parseAnswer(content, keys);
  if (!parsed) return { ok: false, error: "incomplete_translation" };

  return { ok: true, fields: { ...unchanged, ...parsed } };
}
