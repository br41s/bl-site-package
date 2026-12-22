// Multi-language legal pages (aviso-legal, privacidad, cookies, uso-de-ia):
// localized generation, hreflang/canonical, translation notice, and the
// byte-compatible single-language case. Lives in src/ (never under site/) so
// the Eleventy data loader does not execute it.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.BL_SITE_DISABLE_REBUILD = "1";
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-i18n-legal-")), "app.db");

const db = (await import("../db/database.js")).default;
const { setConfig, setConfigI18n } = await import("../db/database.js");

const root = join(import.meta.dirname, "../..");

function seedBase(style) {
  db.prepare("DELETE FROM config").run();
  db.prepare("DELETE FROM config_i18n").run();
  const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
  for (const [k, v] of Object.entries({
    site_style: style,
    company_name: "Taller Prueba",
    site_url: "https://taller.example",
    page_index_title: "Inicio ES",
  })) put.run(k, v);
}

function build() {
  const out = mkdtempSync(join(tmpdir(), "bl-site-i18n-legal-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
  return {
    out,
    read: (file) => readFileSync(join(out, file), "utf8"),
  };
}

function countTag(html, tag) {
  const re = new RegExp(`\\{%[-]?\\s*${tag}\\s`, "g");
  return (html.match(re) || []).length;
}

describe("single language (no i18n config)", () => {
  let b;
  before(() => {
    seedBase("");
    b = build();
  });

  test("legal pages exist at root with lang es and expected titles, no hreflang, no translation notice", () => {
    const cases = [
      ["aviso-legal.html", "Aviso legal"],
      ["privacidad.html", "Política de privacidad"],
      ["cookies.html", "Política de cookies"],
      ["uso-de-ia.html", "Uso de inteligencia artificial"],
    ];
    for (const [file, title] of cases) {
      const html = b.read(file);
      assert.ok(html.includes('<html lang="es"'), `${file} missing lang=es`);
      assert.match(html, new RegExp(`<title>${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), `${file} wrong title`);
      assert.ok(!html.includes("hreflang"), `${file} should not have hreflang`);
      assert.ok(!html.includes("legal-translation-note"), `${file} should not have translation notice`);
    }
  });

  test("uso-de-ia names no machine translation on a single-language site", () => {
    assert.ok(!b.read("uso-de-ia.html").includes("Traducciones."));
  });

  test("privacidad without legal_email points to the contact form without «a el»", () => {
    const html = b.read("privacidad.html");
    assert.ok(!/\ba el\b/.test(html), "privacidad.html says «a el»");
    assert.ok(html.includes("a través del <a href="), html);
  });
});

describe("multi language (default de, site_languages de,es,en)", () => {
  let b;
  before(() => {
    seedBase("");
    setConfig("default_language", "de");
    setConfig("site_languages", "de,es,en");
    // default (de) content in bare keys
    setConfig("page_index_title", "Start DE");
    // make es and en live languages
    setConfigI18n("page_index_title", "es", "Inicio ES");
    setConfigI18n("page_index_title", "en", "Home EN");
    b = build();
  });

  test("builds localized legal pages with correct lang", () => {
    const de = b.read("impressum.html");
    const es = b.read("es/aviso-legal.html");
    const en = b.read("en/legal-notice.html");
    assert.ok(de.includes('<html lang="de"'), de.slice(0, 200));
    assert.ok(es.includes('<html lang="es"'), es.slice(0, 200));
    assert.ok(en.includes('<html lang="en"'), en.slice(0, 200));

    const dePriv = b.read("datenschutz.html");
    const esPriv = b.read("es/privacidad.html");
    const enPriv = b.read("en/privacy.html");
    assert.ok(dePriv.includes('<html lang="de"'));
    assert.ok(esPriv.includes('<html lang="es"'));
    assert.ok(enPriv.includes('<html lang="en"'));

    assert.ok(b.read("cookies.html").includes('<html lang="de"'));
    assert.ok(b.read("es/cookies.html").includes('<html lang="es"'));
    assert.ok(b.read("en/cookies.html").includes('<html lang="en"'));

    assert.ok(b.read("ki-nutzung.html").includes('<html lang="de"'));
    assert.ok(b.read("es/uso-de-ia.html").includes('<html lang="es"'));
    assert.ok(b.read("en/ai-use.html").includes('<html lang="en"'));
  });

  test("uso-de-ia names machine translation in every language", () => {
    assert.ok(b.read("ki-nutzung.html").includes("<strong>Übersetzungen.</strong>"));
    assert.ok(b.read("es/uso-de-ia.html").includes("<strong>Traducciones.</strong>"));
    assert.ok(b.read("en/ai-use.html").includes("<strong>Translations.</strong>"));
  });

  test("datenschutz.html has hreflang de, es, en and x-default", () => {
    const html = b.read("datenschutz.html");
    assert.ok(html.includes('hreflang="de"'));
    assert.ok(html.includes('hreflang="es"'));
    assert.ok(html.includes('hreflang="en"'));
    assert.ok(html.includes('hreflang="x-default"'));
  });

  test("the default language (de) is the binding one: its page has no notice, the others point to it", () => {
    assert.ok(!b.read("datenschutz.html").includes("legal-translation-note"));
    const es = b.read("es/privacidad.html");
    assert.ok(es.includes("legal-translation-note"), "es page carries the notice");
    assert.ok(es.includes('<a href="/datenschutz">versión en alemán</a>'), es);
    const en = b.read("en/privacy.html");
    assert.ok(en.includes('<a href="/datenschutz">German version</a>'), en);
  });

  test("internal legal links are localized per page language", () => {
    const de = b.read("datenschutz.html");
    const en = b.read("en/privacy.html");
    // datenschutz links to cookies page in default (de) path
    assert.ok(de.includes('href="/cookies"'));
    // en privacy links to en cookies
    assert.ok(en.includes('href="/en/cookies"'));
  });

  test("Spanish-only pages link the default language's legal and contact pages", () => {
    // The cart and the sales terms exist in one language only; with German as the default,
    // /privacidad, /aviso-legal and /contacto are not built (s-iwo6rc, 2026-12-21).
    const cart = b.read("carrito/index.html");
    const terms = b.read("condiciones.html");
    assert.ok(cart.includes('href="/datenschutz"'), "cart links the privacy policy");
    assert.ok(terms.includes('href="/impressum"'), "terms link the legal notice");
    for (const html of [cart, terms]) {
      assert.ok(!/href="\/(privacidad|aviso-legal|contacto)"/.test(html), html.match(/href="\/(privacidad|aviso-legal|contacto)"/)?.[0]);
    }
  });
});

describe("multi language without Spanish (default de, site_languages de,en)", () => {
  let b;
  before(() => {
    seedBase("");
    setConfig("default_language", "de");
    setConfig("site_languages", "de,en");
    setConfig("page_index_title", "Start DE");
    setConfigI18n("page_index_title", "en", "Home EN");
    b = build();
  });

  test("datenschutz.html has no legal-translation-note; the English page points to it", () => {
    assert.ok(!b.read("datenschutz.html").includes("legal-translation-note"));
    assert.ok(b.read("en/privacy.html").includes('<a href="/datenschutz">German version</a>'));
  });
});

describe("legal partials keep same Nunjucks logic across languages", () => {
  test("de, en and fr partials have same number of {% if and {% for tags as es", () => {
    const pages = ["aviso-legal", "privacidad", "cookies", "uso-de-ia"];
    for (const page of pages) {
      const es = readFileSync(join(root, "site/_includes/legal", `${page}.es.njk`), "utf8");
      const de = readFileSync(join(root, "site/_includes/legal", `${page}.de.njk`), "utf8");
      const en = readFileSync(join(root, "site/_includes/legal", `${page}.en.njk`), "utf8");
      const fr = readFileSync(join(root, "site/_includes/legal", `${page}.fr.njk`), "utf8");
      assert.equal(countTag(fr, "if"), countTag(es, "if"), `${page} fr if count`);
      assert.equal(countTag(fr, "for"), countTag(es, "for"), `${page} fr for count`);
      assert.equal(countTag(de, "if"), countTag(es, "if"), `${page} de if count`);
      assert.equal(countTag(en, "if"), countTag(es, "if"), `${page} en if count`);
      assert.equal(countTag(de, "for"), countTag(es, "for"), `${page} de for count`);
      assert.equal(countTag(en, "for"), countTag(es, "for"), `${page} en for count`);
    }
  });
});

describe("multi language (default es) — J2 listKey alternates", () => {
  let b;
  before(() => {
    seedBase("");
    setConfig("default_language", "es");
    setConfig("site_languages", "es,de");
    setConfig("page_index_title", "Inicio ES");
    setConfigI18n("page_index_title", "de", "Start DE");
    b = build();
  });

  test("de/datenschutz.html carries hreflang alternates for es, de and x-default", () => {
    const html = b.read("de/datenschutz.html");
    assert.ok(html.includes('<html lang="de"'), html.slice(0, 200));
    assert.ok(html.includes('hreflang="es"'));
    assert.ok(html.includes('hreflang="de"'));
    assert.ok(html.includes('hreflang="x-default"'));
  });

  test("with Spanish as default, the German page says the Spanish version prevails and Spanish has no notice", () => {
    assert.ok(b.read("de/datenschutz.html").includes('<a href="/privacidad">spanische Fassung</a>'));
    assert.ok(!b.read("privacidad.html").includes("legal-translation-note"));
  });

  test("sitemap has a <loc> for /de/datenschutz", () => {
    const xml = b.read("sitemap.xml");
    assert.ok(xml.includes("<loc>https://taller.example/de/datenschutz</loc>"), xml);
  });
});

describe("French", () => {
  test("as an extra language: home and legal pages under /fr/, with their notice", () => {
    seedBase("");
    setConfig("default_language", "de");
    setConfig("site_languages", "de,fr");
    setConfig("page_index_title", "Start DE");
    setConfigI18n("page_index_title", "fr", "Accueil FR");
    setConfigI18n("page_contacto_title", "fr", "Contact FR");
    const b = build();
    const home = b.read("fr/index.html");
    assert.ok(home.includes('<html lang="fr"') && home.includes("Accueil FR"), home.slice(0, 200));
    assert.ok(b.read("index.html").includes('hreflang="fr" href="https://taller.example/fr/"'));
    assert.ok(b.read("fr/contact.html").includes("Envoyer"));
    for (const file of ["fr/mentions-legales.html", "fr/confidentialite.html", "fr/cookies.html", "fr/usage-ia.html"]) {
      const html = b.read(file);
      assert.ok(html.includes('<html lang="fr"'), file);
      assert.ok(html.includes("version allemande</a>"), file);
    }
    assert.ok(b.read("impressum.html").includes('hreflang="fr"'));
  });

  test("as the main language: French slugs at the root, and the other languages defer to it", () => {
    seedBase("");
    setConfig("default_language", "fr");
    setConfig("site_languages", "fr,es");
    setConfig("page_index_title", "Accueil FR");
    setConfigI18n("page_index_title", "es", "Inicio ES");
    const b = build();
    assert.ok(b.read("index.html").includes('<html lang="fr"'));
    assert.ok(!b.read("confidentialite.html").includes("legal-translation-note"));
    assert.ok(b.read("es/privacidad.html").includes('<a href="/confidentialite">versión en francés</a>'));
  });
});
