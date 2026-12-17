// Layout Studio: a real build must render the Studio nav/hero/footer structure,
// the shared interior pages, and a German-default multi-language page with the
// English nav label. Lives in src/ (never under site/) so the Eleventy data
// loader does not execute it — see src/build/no-tests-in-site.test.js.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.BL_SITE_DISABLE_REBUILD = "1";
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-studio-")), "app.db");

const db = (await import("../db/database.js")).default;
const { setConfigI18n } = await import("../db/database.js");

const root = join(import.meta.dirname, "../..");

function seedBase() {
  db.prepare("DELETE FROM config").run();
  db.prepare("DELETE FROM config_i18n").run();
  db.prepare("DELETE FROM articles").run();
  const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
  for (const [k, v] of Object.entries({
    site_style: "studio",
    company_name: "Studio Norte",
    site_url: "https://studio.example",
    page_index_title: "Hazlo *real*",
    page_index_subtitle: "Diseño que mueve",
    page_index_desc: "Un estudio creativo para marcas con hambre.",
    page_index_body: "## Por qué nosotros\n\nTexto de cuerpo.",
    page_index_highlights: "Rápido\nCercano\nCon carácter",
    page_servicios_title: "Lo que *hacemos*",
    page_servicios_subtitle: "Servicios claros",
    page_servicios_desc: "Intro de servicios.\n\n### Branding\n\nIdentidad con voz propia.\n\n### Web\n\nSitios que cargan y convierten.\n\n### Estrategia\n\nDecisiones con sentido.",
    page_quienes_title: "Quiénes *somos*",
    page_quienes_subtitle: "Un equipo pequeño",
    page_quienes_desc: "Somos un estudio.\n\n### Ana\n\nDirectora creativa.\n\n### Luis\n\nDesarrollo.",
    page_contacto_title: "Hablemos",
    page_contacto_subtitle: "Cuéntanos tu idea",
    page_contacto_desc: "Estamos a un mensaje.",
    biz_phone: "+34 600 111 222",
    biz_hours: "Lun-Vie 9:00-18:00",
    biz_city: "Vigo",
    sector: "Estudio creativo",
  })) put.run(k, v);

  const ins = db.prepare(
    "INSERT INTO articles (title, slug, content, excerpt, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'published', ?, ?)"
  );
  ins.run("Primer post", "primer-post", "Contenido uno", "Resumen uno", "2026-01-10 10:00:00", "2026-01-10 10:00:00");
  ins.run("Segundo post", "segundo-post", "Contenido dos", "Resumen dos", "2026-02-10 10:00:00", "2026-02-10 10:00:00");
}

function build() {
  const out = mkdtempSync(join(tmpdir(), "bl-site-studio-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
  return (file) => readFileSync(join(out, file), "utf8");
}

describe("Studio layout build", () => {
  let read;
  before(() => {
    seedBase();
    read = build();
  });

  test("index renders the Studio structure", () => {
    const html = read("index.html");
    assert.ok(html.includes('data-style="studio"'), "data-style");
    assert.ok(html.includes('/style-studio.css'), "stylesheet");
    assert.ok(html.includes('class="site-nav s-bar"'), "nav root class");
    assert.ok(html.includes('class="site-hero s-hero'), "hero root class");
    assert.ok(html.includes('class="site-footer s-footer"'), "footer root class");
    assert.ok(html.includes('id="theme-toggle"'), "theme toggle");
    assert.ok(html.includes('id="cart-count-badge"'), "cart badge");
    assert.ok(!html.includes("footer-credit") && !html.includes('href="https://biglobster.top/"'), "no maker credit or link");
    // AI transparency notice (footer_ai_notice rendered in footer)
    assert.ok(html.includes('s-footer-ai') || html.includes("Reglamento (UE) 2024/1689") || html.includes("inteligencia artificial"), "AI notice");
  });

  test("interior pages exist and carry the Studio footer", () => {
    for (const file of ["quienes-somos.html", "servicios.html", "contacto.html", "blog/index.html", "404.html"]) {
      const html = read(file);
      assert.ok(html.includes('class="site-footer s-footer"'), `${file} missing studio footer`);
    }
  });
});

describe("Studio layout multi-language (de default, en)", () => {
  test("builds en/index.html in English with the English contact nav label", () => {
    seedBase();
    // German-default multi-language build.
    const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
    put.run("default_language", "de");
    put.run("site_languages", "de,en");
    put.run("page_index_title", "Mach es *echt*");
    put.run("page_quienes_title", "Über uns");
    put.run("page_servicios_title", "Leistungen");
    put.run("page_contacto_title", "Kontakt");
    // English translation for the index page.
    setConfigI18n("page_index_title", "en", "Make it *real*");
    const read = build();
    const en = read("en/index.html");
    assert.ok(en.includes('lang="en"'), "lang en");
    // English nav label for contact inside the Studio nav.
    assert.ok(en.includes("Contact"), "english contact label");
    assert.ok(en.includes('class="site-nav s-bar"'), "studio nav on en page");
  });
});
