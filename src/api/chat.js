import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import db, { getConfig, setConfig } from "../db/database.js";
import { scheduleRebuild } from "../build/rebuild.js";
import { asyncHandler } from "../middleware/async-handler.js";
// Paid by default (the client's own OpenRouter credit, a few cents per article); the free
// models below are only the last resort when the paid one errors or the key has no credit.
import { getAgentApiKey, getAgentModel } from "../ai/agent-config.js";
import { translateArticleGroup } from "./blog.js";
import { currentLanguages, translateConfigTexts } from "./site.js";
import { SUPPORTED_LANGUAGES } from "../i18n/languages.js";

const router = Router();

// Authenticated, but cap request rate so a leaked/shared panel password can't
// drain the client's BYOK OpenRouter credit.
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: "Demasiadas peticiones al asistente, espera un momento.",
});
const FREE_MODELS_FALLBACK = [
  "openai/gpt-oss-20b:free",
  "nvidia/nemotron-nano-9b-v2:free",
  "liquid/lfm-2.5-2.6b:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3-nano-30b-a3b:free",
];
const ALLOWED_TEXT_KEYS = new Set([
  "page_index_title",
  "page_index_subtitle",
  "page_index_desc",
  "page_index_body",
  "page_quienes_title",
  "page_quienes_subtitle",
  "page_quienes_desc",
  "page_servicios_title",
  "page_servicios_subtitle",
  "page_servicios_desc",
  "page_contacto_title",
  "page_contacto_subtitle",
  "page_contacto_desc",
  "page_blog_title",
  "page_blog_subtitle",
]);

// The default language's name as the Spanish reply words it ("El texto en
// español ya está guardado"): the label in SUPPORTED_LANGUAGES is the language's
// own name, which would read "El texto en Español".
const DEFAULT_LANGUAGE_NAMES = {
  es: "español",
  de: "alemán",
  en: "inglés",
};

// OpenRouter's non-streaming completions endpoint can hold a connection open
// with nothing on it, and Node's fetch sets no deadline of its own, so a
// request that never answers never returns. The caller here is usually an
// agent under a watchdog — the content updater's kills the run after 600s
// idle — so a handler that hangs costs the whole job instead of one article.
//
// Two bounds, because one is not enough: a cap per attempt, and a budget
// across the fallback loop, so five slow models in a row cannot add up past
// it either. Both must leave room under a 600s watchdog.
const UPSTREAM_TIMEOUT_MS = 120_000;
const TOTAL_BUDGET_MS = 300_000;

// Did this fail because we ran out of patience, rather than because the
// request was wrong? Covers our own AbortSignal.timeout and undici's internal
// timeouts, which surface as a TypeError carrying a cause code.
const UNDICI_TIMEOUT_CODES = new Set([
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_CONNECT_TIMEOUT",
]);
function isTimeoutError(err) {
  if (!err) return false;
  if (err.name === "TimeoutError" || err.name === "AbortError") return true;
  return UNDICI_TIMEOUT_CODES.has(err.cause?.code);
}

function generateSlug(title) {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll(/[^a-z0-9\s-]/g, "")
    .trim()
    .replaceAll(/\s+/g, "-")
    .replaceAll(/-+/g, "-");
}

function createUniqueArticleSlug(title) {
  let slug = generateSlug(title);
  let suffix = 0;

  while (
    db
      .prepare("SELECT id FROM articles WHERE slug = ?")
      .get(slug + (suffix ? `-${suffix}` : ""))
  ) {
    suffix++;
  }

  if (suffix) slug = `${slug}-${suffix}`;
  return slug;
}

function applyUpdateTextsAction(data) {
  if (!data || typeof data !== "object") {
    return {
      actionResult: { type: "texts_updated", keys: [], rejected: [] },
      feedback:
        "\n\n⚠️ No reconocí las secciones que intenté modificar. Dime exactamente qué página quieres cambiar (Inicio, Quiénes somos, Servicios, Contacto o Blog).",
    };
  }

  const updatedKeys = [];
  const rejectedKeys = [];
  for (const [key, value] of Object.entries(data)) {
    if (!ALLOWED_TEXT_KEYS.has(key) || value === undefined || value === null) {
      rejectedKeys.push(key);
      continue;
    }
    setConfig(key, String(value));
    updatedKeys.push(key);
  }

  let feedback = "";
  if (!updatedKeys.length) {
    feedback =
      "\n\n⚠️ No reconocí las secciones que intenté modificar. Dime exactamente qué página quieres cambiar (Inicio, Quiénes somos, Servicios, Contacto o Blog).";
  } else if (rejectedKeys.length) {
    feedback =
      "\n\n✓ Actualicé: " +
      updatedKeys.join(", ") +
      ". No reconocí: " +
      rejectedKeys.join(", ") +
      ".";
  }

  return {
    actionResult: {
      type: "texts_updated",
      keys: updatedKeys,
      rejected: rejectedKeys,
    },
    feedback,
  };
}

function applyCreateArticleAction(data) {
  if (!data || typeof data !== "object")
    return { actionResult: null, feedback: "" };

  const title = typeof data.title === "string" ? data.title.trim() : "";
  const content = typeof data.content === "string" ? data.content.trim() : "";
  const excerpt = typeof data.excerpt === "string" ? data.excerpt.trim() : "";
  const status = data.status === "published" ? "published" : "draft";

  if (!title || !content) return { actionResult: null, feedback: "" };

  const slug = createUniqueArticleSlug(title);
  const { lastInsertRowid: id } = db
    .prepare(
      "INSERT INTO articles (title, slug, content, excerpt, status) VALUES (?, ?, ?, ?, ?)",
    )
    .run(title, slug, content, excerpt, status);
  scheduleRebuild();

  return { actionResult: { type: "article_created", id }, feedback: "" };
}

function resolveActionResult(action) {
  if (!action || typeof action !== "object")
    return { actionResult: null, feedback: "" };
  if (action.type === "update_texts")
    return applyUpdateTextsAction(action.data);
  if (action.type === "create_article")
    return applyCreateArticleAction(action.data);
  return { actionResult: null, feedback: "" };
}

// Translate what the agent just wrote into every other enabled language. The
// helpers make one call per language, in parallel and each capped at 120s, and
// they run after the main answer (capped at 300s), so the handler stays under
// the 600s watchdog the calling agents run under.
async function translateActionResult(actionResult) {
  const { default: def, codes } = currentLanguages();
  const targets = codes.filter((code) => code !== def);

  let result;
  try {
    if (actionResult.type === "article_created") {
      result = await translateArticleGroup(actionResult.id);
    } else if (
      actionResult.type === "texts_updated" &&
      actionResult.keys.length
    ) {
      result = await translateConfigTexts(actionResult.keys);
    } else {
      return null;
    }
  } catch {
    // A throw costs the languages, never the reply: the default-language write
    // already succeeded and is what the customer has.
    result = {
      ok: true,
      created: [],
      updated: [],
      translated: [],
      failed: targets.map((lang) => ({ lang, error: "error" })),
    };
  }

  if (!result.ok) return null;

  const done =
    actionResult.type === "article_created"
      ? [...result.created, ...result.updated].map((item) => item.lang)
      : result.translated.map((item) => item.lang);
  const failed = result.failed || [];
  if (!done.length && !failed.length) return null;

  const labels = (langs) =>
    langs.map((lang) => SUPPORTED_LANGUAGES[lang]?.label || lang).join(", ");
  let text = "";
  if (done.length) text += `\n\n🌐 También en: ${labels(done)}.`;
  if (failed.length) {
    const surface = actionResult.type === "article_created" ? "Blog" : "Páginas";
    text +=
      `\n\n⚠️ No pude traducirlo a: ${labels(failed.map((item) => item.lang))}.` +
      ` El texto en ${DEFAULT_LANGUAGE_NAMES[def] || def} ya está guardado;` +
      ` añade esa traducción desde el panel, en el selector de idioma de ${surface}.`;
  }

  return {
    actionResult: { ...actionResult, translations: { done, failed } },
    text,
  };
}

async function applyAgentAction(reply) {
  const actionMatch = reply.match(/<ACTION>([\s\S]*?)<\/ACTION>/);
  let cleanReply = reply.replace(/<ACTION>[\s\S]*?<\/ACTION>/, "").trim();
  let actionResult = null;
  let feedback = "";

  if (!actionMatch) {
    return { reply: cleanReply || reply.trim(), actionResult };
  }

  try {
    const action = JSON.parse(actionMatch[1]);
    const resolved = resolveActionResult(action);
    actionResult = resolved.actionResult;
    feedback = resolved.feedback || "";
  } catch {
    feedback =
      "\n\n⚠️ Intenté aplicar cambios al sitio pero la respuesta no tenía el formato correcto. Puedes pedirme que lo intente de nuevo.";
  }

  if (actionResult) {
    // After the main answer: one call per language, in parallel, 120s each — under the 600s watchdog.
    const translation = await translateActionResult(actionResult);
    if (translation) {
      actionResult = translation.actionResult;
      feedback += translation.text;
    }
  }

  if (feedback) {
    cleanReply = (cleanReply || reply.trim()) + feedback;
  }

  return { reply: cleanReply || reply.trim(), actionResult };
}

async function requestChatCompletion({
  apiKey,
  model,
  messages,
  companyName,
  sector,
  timeoutMs,
}) {
  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      // Covers reading the body too, not just the headers: a response that
      // starts and then stalls mid-article is the same hang to the caller.
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://github.com/braisntext/bl-site-package",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: `Eres el agente de marketing de ${companyName}, empresa del sector ${sector}.
Tu especialidad es crear contenido de marketing: artículos de blog, textos para páginas web y copies persuasivos.

Tienes acceso directo al sitio web del cliente. Cuando el cliente te pida modificar textos de alguna página, DEBES responder con un JSON de acción además del texto.

Si el cliente pide cambiar textos de una página, responde SIEMPRE con este formato exacto al final de tu mensaje:
<ACTION>{"type":"update_texts","data":{"key":"valor","key2":"valor2"}}</ACTION>

Las keys disponibles para cada página son:
- Inicio: page_index_title, page_index_subtitle, page_index_desc (blurb corto del héroe), page_index_body (cuerpo largo en Markdown, debajo del héroe)
- Quiénes somos: page_quienes_title, page_quienes_subtitle, page_quienes_desc
- Servicios: page_servicios_title, page_servicios_subtitle, page_servicios_desc
- Contacto: page_contacto_title, page_contacto_subtitle, page_contacto_desc
- Blog: page_blog_title, page_blog_subtitle

Si el cliente pide crear un artículo de blog, responde con:
<ACTION>{"type":"create_article","data":{"title":"título","content":"contenido completo","excerpt":"resumen corto","status":"draft"}}</ACTION>

NO puedes modificar los datos legales del sitio (razón social, NIF/CIF, domicilio, email legal de las páginas de Privacidad y Aviso Legal). Si el cliente pide cambiarlos, indícale que los edite él mismo en el panel: Mi sitio → Datos legales.

Si no hay acción que aplicar, no incluyas el bloque ACTION.`,
          },
          ...messages,
        ],
        // Without a cap, OpenRouter reserves against the model's max output
        // (up to 65536 tokens on some models) for every request, which can
        // 402 ("This request requires more credits...") against a key's
        // monthly limit long before the key is actually out of credit. A
        // blog article + short <ACTION> block never needs more than this.
        max_tokens: 4096,
      }),
    },
  );

  const rawBody = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      rawBody,
      reply: null,
    };
  }

  const data = rawBody ? JSON.parse(rawBody) : {};
  const replyContent =
    data.choices?.[0]?.message?.content || data.choices?.[0]?.text || null;

  return {
    ok: true,
    status: response.status,
    rawBody,
    reply: typeof replyContent === "string" ? replyContent.trim() : null,
  };
}

// POST /api/chat/send
router.post("/send", requireAuth, chatLimiter, asyncHandler(async (req, res) => {
  const { message } = req.body;
  if (!message) return res.status(400).json({ error: "Mensaje requerido" });

  const apiKey = getAgentApiKey();
  if (!apiKey) {
    return res.json({
      reply:
        "Configura tu OpenRouter API Key en /setup para activar el agente de contenidos.",
    });
  }

  const companyName =
    process.env.CLIENT_COMPANY_NAME ||
    getConfig("company_name") ||
    "la empresa";
  const sector =
    process.env.CLIENT_SECTOR || getConfig("sector") || "industria";
  const model = getAgentModel();
  const modelsToTry = [
    model,
    ...FREE_MODELS_FALLBACK.filter((candidate) => candidate !== model),
  ];

  const history = db
    .prepare("SELECT role, content FROM chat_history ORDER BY id DESC LIMIT 10")
    .all()
    .reverse();

  const messages = [
    ...history.map((r) => ({ role: r.role, content: r.content })),
    { role: "user", content: message },
  ];

  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let timedOut = false;

  try {
    for (const candidateModel of modelsToTry) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        timedOut = true;
        break;
      }

      let result;
      try {
        result = await requestChatCompletion({
          apiKey,
          model: candidateModel,
          messages,
          companyName,
          sector,
          timeoutMs: Math.min(UPSTREAM_TIMEOUT_MS, remaining),
        });
      } catch (err) {
        if (!isTimeoutError(err)) throw err;
        // One wedged model shouldn't lose the run: note it and try the next
        // one. The budget above is what stops this from going on forever.
        console.error(`Chat timeout (${candidateModel}):`, err.message);
        timedOut = true;
        continue;
      }

      if (result.ok && result.reply) {
        const applied = await applyAgentAction(result.reply);
        db.prepare(
          "INSERT INTO chat_history (role, content) VALUES (?, ?)",
        ).run("user", message);
        db.prepare(
          "INSERT INTO chat_history (role, content) VALUES (?, ?)",
        ).run("assistant", applied.reply);

        return res.json({
          reply: applied.reply,
          action: applied.actionResult,
          model: candidateModel,
        });
      }

      // 429 (rate limit) and 402 (no credit on the client's key) both mean "this model
      // can't answer right now": try the next one, which ends in the free models. Before
      // the default became paid, 402 never happened; now a client with an empty OpenRouter
      // balance must keep getting answers instead of a 502.
      if (!result.ok && result.status !== 429 && result.status !== 402) {
        return res
          .status(502)
          .json({ error: "Error al contactar el agente de contenidos." });
      }
    }

    if (timedOut) {
      // 504 so an agent calling this can tell "too slow" from "broken" and
      // retry deliberately; `reply` so the panel, which only renders that
      // field, still says something a client understands.
      return res.status(504).json({
        error: "timeout",
        reply:
          "El agente de contenidos ha tardado demasiado en responder. Inténtalo de nuevo en unos minutos.",
      });
    }

    return res.json({
      reply:
        "El agente está saturado en este momento. Inténtalo en unos segundos.",
    });
  } catch (err) {
    console.error("Chat error:", err);
    res
      .status(500)
      .json({ error: "Error al contactar el agente de contenidos." });
  }
}));

export default router;
