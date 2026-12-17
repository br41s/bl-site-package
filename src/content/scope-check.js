import { normalizeForSearch } from "../utils/text.js";

// What a proposed change takes away, in words the customer can check against
// what they asked for. The panel agent once replaced Shoroban's whole Servicios
// body with one sentence when asked to change one paragraph (2026-12-17); a
// preview that says «quita las secciones Impresión digital y Rotulación, que no
// mencionaste» makes that impossible to miss.
//
// Pure: no database, no model. The request is the customer's own last message.

const HEADING = /^#{2,3}\s+(.+?)\s*#*\s*$/gm;
const MD_LINK = /\]\(([^)\s]+)/g;
const RAW_URL = /\bhttps?:\/\/[^\s)>\]"']+/g;

function headings(text) {
  return [...String(text || "").matchAll(HEADING)].map((m) => m[1].replace(/\*/g, "").trim());
}

function links(text) {
  const s = String(text || "");
  const found = new Set([...s.matchAll(MD_LINK)].map((m) => m[1]));
  for (const m of s.matchAll(RAW_URL)) found.add(m[0]);
  return [...found];
}

const STOP = new Set(["para", "como", "sobre", "nuestro", "nuestra", "nuestros", "nuestras", "servicio", "servicios", "desde", "entre", "todo", "todos", "esta", "este"]);

// Did the request name this thing? Any significant word of it (4+ letters,
// accents and case ignored) appearing in the request counts. Generous on
// purpose: a warning that fires on what the customer did ask for teaches them
// to ignore warnings.
function mentioned(label, request) {
  const req = normalizeForSearch(request || "");
  if (!req) return false;
  return normalizeForSearch(label)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOP.has(w))
    .some((w) => req.includes(w));
}

function asksToRemove(request) {
  return /\b(quita|quitar|elimina|eliminar|borra|borrar|suprime|suprimir|retira|retirar|sin)\b/i.test(request || "");
}

function parseJson(raw) {
  try {
    const v = JSON.parse(raw || "");
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

// Returns notes for the preview, each { kind, text, unrequested }.
export function scopeNotes(key, before, after, request) {
  const notes = [];
  const removing = asksToRemove(request);

  if (key === "servicios_blocks") {
    const b = parseJson(before)?.ai;
    const a = parseJson(after)?.ai;
    if (b && !a) {
      notes.push({ kind: "removed_block", text: "Quita el bloque del socio entero.", unrequested: !removing });
    }
    if (b && a) {
      const gone = (b.cards || []).map((c) => c?.title).filter((t) => t && !(a.cards || []).some((c) => c?.title === t));
      if (gone.length) {
        const un = gone.filter((t) => !mentioned(t, request));
        notes.push({ kind: "removed_cards", text: `Quita las tarjetas: ${gone.join(", ")}.`, unrequested: un.length > 0 && !removing });
      }
      if (b.url && !a.url) {
        notes.push({ kind: "removed_link", text: `Quita el botón y su enlace (${b.url}).`, unrequested: !removing && !/\b(enlace|link|bot[oó]n|url)\b/i.test(request || "") });
      }
    }
    return notes;
  }

  const goneSections = headings(before).filter((h) => !headings(after).includes(h));
  if (goneSections.length) {
    const un = goneSections.filter((h) => !mentioned(h, request));
    notes.push({
      kind: "removed_sections",
      text: `Quita ${goneSections.length === 1 ? "la sección" : "las secciones"}: ${goneSections.join(", ")}.`,
      unrequested: un.length > 0,
    });
  }
  const goneLinks = links(before).filter((l) => !links(after).includes(l));
  if (goneLinks.length) {
    notes.push({
      kind: "removed_links",
      text: `Quita ${goneLinks.length === 1 ? "el enlace" : "los enlaces"}: ${goneLinks.join(", ")}.`,
      unrequested: !removing && !/\b(enlace|enlaces|link|url)\b/i.test(request || ""),
    });
  }
  return notes;
}

// The agent said it could not do something and sent a change anyway: exactly
// the 2026-12-17 incident («no puedo modificar ese bloque» + a page wiped).
// Such a reply is not trusted to know what it is changing.
const REFUSAL =
  /\b(no\s+(puedo|podemos|es\s+posible|me\s+es\s+posible|tengo\s+(acceso|forma|manera|permiso)|dispongo)|no\s+est[aá]\s+a\s+mi\s+alcance|lamentablemente,?\s+no|desafortunadamente,?\s+no|i\s+can(no|')t)\b/i;

export function refusesInText(text) {
  return REFUSAL.test(String(text || ""));
}
