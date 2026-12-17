// The "Editorial" layout (site_style "editorial"): a magazine/journal structure
// (masthead nav, typographic hero, numbered ruled sections, wordmark footer).
// Built through the same Eleventy child process as production, in a throwaway
// output dir, against a throwaway DB. Lives in src/ (never under site/) so the
// node:test suite cannot run on a real build — see no-tests-in-site.test.js.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A config write would otherwise kick off a real Eleventy build per assertion.
process.env.BL_SITE_DISABLE_REBUILD = "1";
// database.js resolves DB_PATH at import time and refuses to start inside a
// served directory, so point it at a throwaway dir before anything imports it.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-editorial-")), "app.db");

const db = (await import("../db/database.js")).default;
const en = (await import("../i18n/strings/en.js")).default;

const root = join(import.meta.dirname, "../..");

function seed() {
  db.prepare("DELETE FROM config").run();
  db.prepare("DELETE FROM config_i18n").run();
  db.prepare("DELETE FROM articles").run();

  const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
  for (const [k, v] of Object.entries({
    site_style: "editorial",
    company_name: "Estudio Norte",
    site_url: "https://norte.example",
    sector: "Consultoría",
    biz_city: "Vigo",
    biz_phone: "+34 986 000 000",
    biz_hours: "Lun a Vie 9:00-18:00",
    page_index_title: "Ideas que *dejan huella*",
    page_index_subtitle: "Estrategia y diseño con criterio.",
    page_index_desc: "Acompañamos a empresas que quieren crecer con sentido.",
    page_index_body: "## Una forma de trabajar\n\nTexto de portada.",
    page_index_highlights: "Cercanía real\nClaridad\nCompromiso",
    page_servicios_title: "Servicios",
    page_servicios_subtitle: "Lo que hacemos",
    page_servicios_desc: "Acompañamos procesos.\n\n### Estrategia\n\nMirada de conjunto.\n\n### Diseño\n\nForma con propósito.\n\n### Acompañamiento\n\nDe principio a fin.",
    page_quienes_title: "Quiénes somos",
    page_quienes_subtitle: "Un equipo pequeño",
    page_quienes_desc: "Somos un estudio.\n\n### Ana López\n\nDirectora.",
    page_contacto_title: "Contacto",
    page_contacto_subtitle: "Cuéntanos tu proyecto",
    page_contacto_desc: "Estamos cerca.",
  })) put.run(k, v);

  const ins = db.prepare(
    "INSERT INTO articles (title, slug, content, excerpt, status, cta_url, cta_label, badges, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const a1 = "2026-05-10 09:00:00";
  const a2 = "2026-05-12 09:00:00";
  ins.run("Primer artículo", "primer-articulo", "Contenido uno.", "Resumen uno", "published", null, null, "Notas", a1, a1);
  ins.run("Segundo artículo", "segundo-articulo", "Contenido dos.", "Resumen dos", "published", null, null, "Ideas", a2, a2);
}

// One real Eleventy build into a throwaway directory — the same child process
// src/build/rebuild.js spawns, so templates render exactly as in production.
function build() {
  const out = mkdtempSync(join(tmpdir(), "bl-site-editorial-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env },
    encoding: "utf8",
  });
  return { out, status: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}

describe("Editorial layout build", () => {
  let out;
  before(() => {
    seed();
    const r = build();
    assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
    out = r.out;
  });

  test("home renders the editorial structure and required hooks", () => {
    const html = readFileSync(join(out, "index.html"), "utf8");
    assert.match(html, /<html lang="es" data-style="editorial"/);
    assert.ok(html.includes('href="/style-editorial.css"'));
    assert.ok(html.includes('class="site-nav e-masthead"'));
    assert.ok(html.includes('class="site-hero e-hero'));
    assert.ok(html.includes('class="site-footer e-footer"'));
    assert.ok(html.includes('id="theme-toggle"'));
    assert.ok(html.includes('id="cart-count-badge"'));
    assert.ok(html.includes("Parte de los contenidos de este sitio se generan con asistencia de inteligencia artificial."));
    assert.ok(!html.includes("footer-credit") && !html.includes('href="https://biglobster.top/"'), "no maker credit or link");
  });

  test("interior pages and 404 exist and carry the editorial footer", () => {
    for (const file of ["quienes-somos.html", "servicios.html", "contacto.html", "blog/index.html", "404.html"]) {
      assert.ok(existsSync(join(out, file)), `${file} should exist`);
      const html = readFileSync(join(out, file), "utf8");
      assert.ok(html.includes('class="site-footer e-footer"'), `${file} should have editorial footer`);
    }
  });
});

describe("Editorial multi-language build (de default, en secondary)", () => {
  test("builds the English home with lang=en and the English contact label in the nav", () => {
    seed();
    const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
    put.run("default_language", "de");
    put.run("site_languages", "de,en");
    db.prepare(
      "INSERT OR REPLACE INTO config_i18n (key, lang, value) VALUES ('page_index_title', 'en', 'Ideas that *leave a mark*')",
    ).run();

    const r = build();
    assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
    const enHtml = readFileSync(join(r.out, "en/index.html"), "utf8");
    assert.match(enHtml, /<html lang="en" data-style="editorial"/);
    assert.ok(enHtml.includes(en.nav_contact), `nav should contain English contact label "${en.nav_contact}"`);
  });
});
