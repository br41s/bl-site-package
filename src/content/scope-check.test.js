import { test } from "node:test";
import assert from "node:assert/strict";
import { scopeNotes, refusesInText } from "./scope-check.js";

const SERVICIOS = [
  "## Impresión digital",
  "Tarjetas, lonas y catálogos.",
  "## Rotulación",
  "Rótulos y vinilos.",
  "## Inteligencia artificial",
  "Consulta el detalle en [su página](https://partner.example/big.html).",
].join("\n\n");

test("the Shoroban case: one sentence instead of the page names every lost section as unrequested", () => {
  const notes = scopeNotes(
    "page_servicios_desc",
    SERVICIOS,
    "Los servicios de IA los prestamos con un socio tecnológico.",
    "Cambia el párrafo de inteligencia artificial y quita el enlace al socio",
  );
  const sections = notes.find((n) => n.kind === "removed_sections");
  assert.match(sections.text, /Impresión digital, Rotulación, Inteligencia artificial/);
  assert.equal(sections.unrequested, true);
  // The link removal was asked for.
  assert.equal(notes.find((n) => n.kind === "removed_links").unrequested, false);
});

test("removing the one section the customer named is not flagged as unrequested", () => {
  const after = SERVICIOS.replace("## Rotulación\n\nRótulos y vinilos.\n\n", "");
  const [note] = scopeNotes("page_servicios_desc", SERVICIOS, after, "Quita la sección de rotulación");
  assert.equal(note.kind, "removed_sections");
  assert.equal(note.unrequested, false);
});

test("an edit inside one paragraph produces no notes", () => {
  const after = SERVICIOS.replace("Rótulos y vinilos.", "Rótulos, vinilos y señalética.");
  assert.deepEqual(scopeNotes("page_servicios_desc", SERVICIOS, after, "mejora el texto de rotulación"), []);
});

test("servicios_blocks: dropped cards and a dropped button are named", () => {
  const before = JSON.stringify({ ai: { title: "IA", url: "https://p.example", cards: [
    { icon: "chat", title: "Asistente", text: "x" }, { icon: "chart", title: "Informes", text: "y" },
  ] } });
  const after = JSON.stringify({ ai: { title: "IA", cards: [{ icon: "chat", title: "Asistente", text: "x" }] } });
  const notes = scopeNotes("servicios_blocks", before, after, "cambia la intro");
  assert.deepEqual(notes.map((n) => [n.kind, n.unrequested]), [["removed_cards", true], ["removed_link", true]]);
});

test("a reply that says it cannot do something is recognised", () => {
  for (const text of [
    "Lo siento, no puedo modificar ese bloque desde aquí.",
    "Lamentablemente no tengo acceso al bloque del socio.",
    "No es posible cambiar el enlace.",
  ]) assert.ok(refusesInText(text), text);
  for (const text of ["Te enseño la propuesta.", "He cambiado el párrafo; puedes revisarlo."])
    assert.ok(!refusesInText(text), text);
});
