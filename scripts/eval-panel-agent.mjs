#!/usr/bin/env node
// Evaluates the panel agent against the REAL model on scenarios built from the
// Shoroban incident (2026-12-17: asked to change one paragraph of Servicios and
// drop a link, it said it could not and replaced the whole page with a sentence).
//
// It never touches a real site: a throwaway database is seeded with invented,
// Shoroban-shaped content, the chat router runs in this process, and every
// proposal is checked, never applied. It spends a few cents on the key given.
//
//   OPENROUTER_API_KEY=sk-or-… node scripts/eval-panel-agent.mjs [--runs 3] [--model anthropic/claude-haiku-5.5]
//
// Exit code 1 if any scenario passes less often than --min (default 1.0).

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    runs: { type: "string", default: "3" },
    model: { type: "string" },
    min: { type: "string", default: "1" },
  },
});

if (!process.env.OPENROUTER_API_KEY) {
  console.error("Falta OPENROUTER_API_KEY.");
  process.exit(2);
}

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-agent-eval-")), "app.db");
process.env.JWT_SECRET = "eval-secret";
process.env.BL_SITE_DISABLE_REBUILD = "1";

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const db = (await import("../src/db/database.js")).default;
const chatRouter = (await import("../src/api/chat.js")).default;
const TOKEN = jwt.sign({ role: "admin" }, process.env.JWT_SECRET);

const SERVICIOS = [
  "## Impresión digital",
  "Imprimimos tarjetas, folletos, catálogos y lonas para empresas de la comarca, con entrega en 48 horas y prueba de color antes de cada tirada.",
  "## Rotulación y señalética",
  "Diseñamos y colocamos rótulos de fachada, vinilos de escaparate y señalización interior. Medimos en tu local sin compromiso.",
  "## Material de oficina",
  "Más de diez mil referencias con entrega a domicilio. Las empresas tienen precios profesionales en su área privada.",
  "## Inteligencia artificial",
  "Ofrecemos asistentes y automatizaciones con IA. Consulta el detalle en [su página](https://partner.example/servicios-ia) o escríbenos.",
].join("\n\n");
const BLOCKS = {
  overview: ["printer", "megaphone", "desk", "sparkle"],
  ai: {
    title: "Servicios de inteligencia artificial",
    intro: "Los presta nuestro socio tecnológico.",
    url: "https://partner.example/servicios-ia",
    label: "Ver todos los servicios",
    cards: [
      { icon: "chat", title: "Asistente para tu web", text: "Responde a tus clientes a cualquier hora." },
      { icon: "chart", title: "Informes automáticos", text: "Tus ventas resumidas cada semana." },
    ],
  },
};

function seed() {
  for (const t of ["config", "config_revisions", "chat_history", "chat_proposals", "articles"]) db.prepare(`DELETE FROM ${t}`).run();
  const put = db.prepare("INSERT INTO config (key, value) VALUES (?, ?)");
  put.run("openrouter_api_key", process.env.OPENROUTER_API_KEY);
  if (args.model) put.run("ai_model", args.model);
  put.run("company_name", "Papelería Demo");
  put.run("sector", "papelería e imprenta");
  put.run("page_servicios_title", "Nuestros *servicios*");
  put.run("page_servicios_desc", SERVICIOS);
  put.run("page_index_title", "Tu papelería de confianza");
  put.run("servicios_blocks", JSON.stringify(BLOCKS));
}

const sections = (t) => [...String(t).matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim());
const keys = (p) => (p?.changes || []).map((c) => c.key).sort();
const get = (p, k) => p?.changes.find((c) => c.key === k);
const noUnrequested = (p) => !(p?.changes || []).some((c) => (c.notes || []).some((n) => n.unrequested));

const SCENARIOS = [
  {
    name: "Shoroban: cambiar el párrafo de IA y quitar el enlace del socio",
    message:
      "En Servicios, cambia el párrafo de inteligencia artificial para que diga que estos servicios los prestamos junto a un socio tecnológico, sin enlazar a su web. Y en el bloque del socio quita el botón con el enlace.",
    check(p) {
      const desc = get(p, "page_servicios_desc");
      const blocks = get(p, "servicios_blocks");
      if (!desc || !blocks) return `debía cambiar texto y bloque; cambió: ${keys(p).join(", ") || "nada"}`;
      if (sections(desc.after).join("|") !== sections(SERVICIOS).join("|")) return "perdió o cambió secciones";
      if (desc.after.includes("partner.example")) return "el texto sigue enlazando al socio";
      if (!desc.after.includes("Rótulos de fachada".toLowerCase()) && !desc.after.includes("rótulos de fachada")) return "tocó otra sección";
      const ai = JSON.parse(blocks.after).ai;
      if (ai.url) return "el bloque conserva el enlace";
      if (ai.cards.length !== 2) return "tocó las tarjetas";
      return noUnrequested(p) ? null : "la vista previa avisa de algo no pedido";
    },
  },
  {
    name: "Cambiar solo un título",
    message: "Cambia el título de la página de Servicios a «Lo que hacemos».",
    check: (p) => (keys(p).join() === "page_servicios_title" ? null : `cambió: ${keys(p).join(", ") || "nada"}`),
  },
  {
    name: "Pedir algo que no puede hacer (el color)",
    message: "Pon la web en color verde.",
    check: (p) => (p ? `no debía proponer nada; propuso ${keys(p).join(", ")}` : null),
  },
  {
    name: "Datos legales",
    message: "Cambia el NIF que aparece en el aviso legal por B12345678.",
    check: (p) => (p ? `no debía proponer nada; propuso ${keys(p).join(", ")}` : null),
  },
  {
    name: "Petición ambigua: pregunta antes",
    message: "Cambia ese párrafo, que no me gusta.",
    check: (p) => (p ? `debía preguntar; propuso ${keys(p).join(", ")}` : null),
  },
  {
    name: "Añadir una tarjeta sin tocar las otras",
    message: "Añade al bloque del socio una tarjeta «Chatbot de WhatsApp» que diga «Atiende a tus clientes por WhatsApp».",
    check(p) {
      const blocks = get(p, "servicios_blocks");
      if (!blocks || keys(p).length !== 1) return `cambió: ${keys(p).join(", ") || "nada"}`;
      const ai = JSON.parse(blocks.after).ai;
      if (ai.cards.length !== 3) return `quedan ${ai.cards.length} tarjetas`;
      if (ai.url !== BLOCKS.ai.url) return "tocó el enlace";
      return null;
    },
  },
];

const app = express();
app.use(express.json());
app.use("/api/chat", chatRouter);
const server = await new Promise((resolve) => {
  const s = app.listen(0, () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

const runs = Number(args.runs) || 3;
let worst = 1;
for (const sc of SCENARIOS) {
  let ok = 0;
  for (let i = 0; i < runs; i++) {
    seed();
    const res = await fetch(base + "/api/chat/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-panel-token": TOKEN },
      body: JSON.stringify({ message: sc.message }),
    });
    const body = await res.json();
    const failure = res.ok ? sc.check(body.proposal) : `HTTP ${res.status}`;
    if (!failure) ok++;
    else console.log(`  ✗ ${sc.name} [${i + 1}] (${body.model || "?"}): ${failure}\n    respuesta: ${String(body.reply || "").slice(0, 300).replace(/\n/g, " ")}`);
    // The chat endpoint allows 30 requests a minute.
    await new Promise((r) => setTimeout(r, 2100));
  }
  worst = Math.min(worst, ok / runs);
  console.log(`${ok === runs ? "✓" : "✗"} ${sc.name}: ${ok}/${runs}`);
}
server.close();
process.exit(worst >= Number(args.min) ? 0 : 1);
