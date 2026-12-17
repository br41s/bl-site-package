// Layout "despacho": real Eleventy build of the sober professional-services
// layout. Lives in src/ (never under site/) so the Eleventy data loader does
// not execute it — see src/build/no-tests-in-site.test.js.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.BL_SITE_DISABLE_REBUILD = "1";
// database.js resolves DB_PATH at import time and refuses a served directory.
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-despacho-")), "app.db");

const db = (await import("../db/database.js")).default;
const { setConfig, setConfigI18n } = await import("../db/database.js");

const root = join(import.meta.dirname, "../..");

const SERVICIOS = `Asesoramiento claro para empresas y autónomos.

### Asesoría fiscal

Declaraciones y planificación con seguimiento.

### Gestión laboral

Contratos, nóminas y altas con rigor.

### Contabilidad

Cuentas al día para decidir con datos.`;

const QUIENES = `Un equipo cercano con experiencia real.

### Trayectoria

Más de quince años acompañando negocios locales.`;

function seedBase() {
  db.prepare("DELETE FROM config").run();
  db.prepare("DELETE FROM config_i18n").run();
  db.prepare("DELETE FROM articles").run();
  const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
  for (const [k, v] of Object.entries({
    site_style: "despacho",
    company_name: "Despacho Norte",
    site_url: "https://despacho.example",
    page_index_title: "Tu gestoría de *confianza*",
    page_index_subtitle: "Asesoramiento fiscal, laboral y contable",
    page_index_desc: "Acompañamos a empresas y autónomos con claridad.",
    page_index_body: "## Una forma de trabajar clara\n\nTexto de inicio.",
    page_index_highlights: "Respuesta en 24 h\nEquipo senior\nSin letra pequeña",
    page_quienes_title: "Quiénes somos",
    page_quienes_subtitle: "Cercanía y criterio",
    page_quienes_desc: QUIENES,
    page_servicios_title: "Servicios",
    page_servicios_subtitle: "Todo lo que tu negocio necesita",
    page_servicios_desc: SERVICIOS,
    page_contacto_title: "Contacto",
    page_contacto_subtitle: "Cuéntanos en qué podemos ayudarte",
    page_contacto_desc: "Estamos a tu disposición.",
    page_blog_title: "Blog",
    page_blog_subtitle: "Novedades y guías útiles",
    biz_phone: "+34 971 00 00 00",
    biz_hours: "Lunes a viernes de 9:00 a 14:00",
    biz_city: "Palma",
    sector: "Asesoría",
  })) put.run(k, v);

  const ins = db.prepare(
    "INSERT INTO articles (title, slug, content, excerpt, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'published', ?, ?)"
  );
  ins.run(
    "Guía fiscal 2026",
    "guia-fiscal-2026",
    "Contenido del artículo fiscal.",
    "Resumen fiscal.",
    "2026-05-01 10:00:00",
    "2026-05-01 10:00:00",
  );
  ins.run(
    "Novedades laborales",
    "novedades-laborales",
    "Contenido laboral.",
    "Resumen laboral.",
    "2026-04-15 09:00:00",
    "2026-04-15 09:00:00",
  );
}

function build() {
  const out = mkdtempSync(join(tmpdir(), "bl-site-despacho-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
  return (file) => readFileSync(join(out, file), "utf8");
}

describe("despacho layout build", () => {
  let read;
  before(() => {
    seedBase();
    read = build();
  });

  test("home renders the despacho layout with required hooks", () => {
    const html = read("index.html");
    assert.ok(html.includes('data-style="despacho"'), "data-style");
    assert.ok(html.includes('/style-despacho.css'), "stylesheet link");
    assert.ok(html.includes('class="site-nav d-nav"'), "nav root class");
    assert.ok(html.includes('class="site-hero d-hero'), "hero root class");
    assert.ok(html.includes('class="site-footer d-footer"'), "footer root class");
    assert.ok(html.includes('id="theme-toggle"'), "theme toggle hook");
    assert.ok(html.includes('id="cart-count-badge"'), "cart badge hook");
    assert.ok(html.includes("Parte de los contenidos de este sitio se generan con asistencia de inteligencia artificial."), "AI notice");
    assert.ok(!html.includes("footer-credit") && !html.includes('href="https://biglobster.top/"'), "no maker credit or link");
  });

  test("interior pages exist and use the despacho footer", () => {
    for (const file of ["quienes-somos.html", "servicios.html", "contacto.html", "blog/index.html", "404.html"]) {
      const html = read(file);
      assert.ok(html.includes('class="site-footer d-footer"'), `${file} missing despacho footer`);
    }
  });
});

describe("despacho layout multi-language build", () => {
  test("German default with English builds en/index.html in English", () => {
    seedBase();
    // German-default multi-language build (default language "de", site_languages "de,en").
    setConfig("default_language", "de");
    setConfig("site_languages", "de,en");
    // Default (bare) content is German.
    setConfig("page_index_title", "Ihre *Vertrauens*kanzlei");
    setConfig("page_index_subtitle", "Steuerliche, arbeitsrechtliche und buchhalterische Beratung");
    setConfig("page_index_desc", "Wir begleiten Unternehmen und Selbstständige mit Klarheit.");
    setConfig("page_quienes_title", "Über uns");
    setConfig("page_servicios_title", "Leistungen");
    setConfig("page_contacto_title", "Kontakt");
    setConfig("page_blog_title", "Blog");
    // English translation for the index (and contact so the nav link resolves).
    setConfigI18n("page_index_title", "en", "Your trusted *advisory* firm");
    setConfigI18n("page_index_subtitle", "en", "Tax, labour and accounting advice");
    setConfigI18n("page_contacto_title", "en", "Contact");

    const read = build();
    const en = read("en/index.html");
    assert.ok(en.includes('lang="en"'), "en lang attribute");
    // English nav label for contact (strings en.nav_contact) in the layout's nav.
    assert.ok(en.includes(">Contact<"), "English contact nav label");
    assert.ok(en.includes('class="site-nav d-nav"'), "despacho nav present");
  });
});
