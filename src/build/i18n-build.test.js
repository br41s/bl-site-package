// Multi-language build (Eleventy): localized page generation, hreflang/canonical,
// language switcher, and the byte-compatible single-language case. Lives in src/
// (never under site/) so the Eleventy data loader does not execute it.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.BL_SITE_DISABLE_REBUILD = "1";
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "bl-site-i18n-")), "app.db");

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
    page_index_subtitle: "Sub ES",
    page_index_desc: "Desc ES",
    page_quienes_title: "Quiénes somos ES",
    page_quienes_subtitle: "Sub quienes",
    page_quienes_desc: "Desc quienes",
    page_servicios_title: "Servicios ES",
    page_servicios_subtitle: "Sub servicios",
    page_servicios_desc: "Desc servicios",
    page_contacto_title: "Contacto ES",
    page_contacto_subtitle: "Sub contacto",
    page_contacto_desc: "Desc contacto",
  })) put.run(k, v);
}

function build() {
  const out = mkdtempSync(join(tmpdir(), "bl-site-i18n-out-"));
  const r = spawnSync(process.execPath, [join(root, "src/build/eleventy-child.js"), out], {
    cwd: root,
    env: { ...process.env },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}\n${r.stdout}`);
  return {
    out,
    read: (file) => readFileSync(join(out, file), "utf8"),
    exists: (file) => existsSync(join(out, file)),
  };
}

describe("single language (no i18n config)", () => {
  test("Clásico: root pages exist, no hreflang/switcher, no lang dirs, sitemap has no xhtml", () => {
    seedBase("");
    const b = build();
    const index = b.read("index.html");
    assert.ok(index.includes('<html lang="es" data-style="clasico"'), index.slice(0, 200));
    assert.ok(!index.includes("hreflang"));
    assert.ok(!index.includes("site-lang-switch"));
    for (const f of ["quienes-somos.html", "servicios.html", "contacto.html", "404.html"]) {
      assert.equal(b.exists(f), true, f);
    }
    assert.equal(b.exists("de/index.html"), false);
    assert.equal(b.exists("en/index.html"), false);
    const sitemap = b.read("sitemap.xml");
    assert.ok(!sitemap.includes("xhtml"));
  });

  test("Cálida: root pages exist, no hreflang/switcher, no lang dirs", () => {
    seedBase("calida");
    const b = build();
    const index = b.read("index.html");
    assert.ok(index.includes('<html lang="es" data-style="calida"'), index.slice(0, 200));
    assert.ok(!index.includes("hreflang"));
    assert.ok(!index.includes("site-lang-switch"));
    for (const f of ["quienes-somos.html", "servicios.html", "contacto.html", "404.html"]) {
      assert.equal(b.exists(f), true, f);
    }
    assert.equal(b.exists("de/index.html"), false);
    assert.equal(b.exists("en/index.html"), false);
  });
});

describe("multi language", () => {
  let b;
  before(() => {
    seedBase("");
    // default language is German; default (bare config keys) hold German copy
    setConfig("default_language", "de");
    setConfig("site_languages", "de,es,en");
    // overwrite bare keys with German (default language content)
    setConfig("page_index_title", "Start DE");
    setConfig("page_quienes_title", "Über uns DE");
    setConfig("page_servicios_title", "Leistungen DE");
    setConfig("page_contacto_title", "Kontakt DE");
    // Spanish translations: index + quienes + contacto only
    setConfigI18n("page_index_title", "es", "Inicio ES");
    setConfigI18n("page_quienes_title", "es", "Quienes ES");
    setConfigI18n("page_contacto_title", "es", "Contacto ES");
    // English: index only
    setConfigI18n("page_index_title", "en", "Home EN");
    b = build();
  });

  test("builds the expected localized pages", () => {
    assert.equal(b.exists("index.html"), true);
    assert.equal(b.exists("ueber-uns.html"), true);
    assert.equal(b.exists("kontakt.html"), true);
    assert.equal(b.exists("es/index.html"), true);
    assert.equal(b.exists("es/quienes-somos.html"), true);
    assert.equal(b.exists("es/contacto.html"), true);
    assert.equal(b.exists("en/index.html"), true);
    // en has no translated about page
    assert.equal(b.exists("en/about-us.html"), false);
  });

  test("lang attributes and localized nav text", () => {
    const de = b.read("index.html");
    const es = b.read("es/index.html");
    assert.ok(de.includes('<html lang="de"'), de.slice(0, 200));
    assert.ok(es.includes('<html lang="es"'), es.slice(0, 200));
    assert.ok(de.includes("Über uns"));
    assert.ok(es.includes("Quiénes somos"));
  });

  test("hreflang, canonical and x-default on ueber-uns.html", () => {
    const html = b.read("ueber-uns.html");
    assert.ok(html.includes('<link rel="canonical" href="https://taller.example/ueber-uns">'));
    assert.ok(html.includes('hreflang="de" href="https://taller.example/ueber-uns"'));
    assert.ok(html.includes('hreflang="es" href="https://taller.example/es/quienes-somos"'));
    assert.ok(html.includes('hreflang="x-default" href="https://taller.example/ueber-uns"'));
  });

  test("es/quienes-somos.html has its own canonical and no en alternate", () => {
    const html = b.read("es/quienes-somos.html");
    assert.ok(html.includes('<link rel="canonical" href="https://taller.example/es/quienes-somos">'));
    assert.ok(!html.includes('<link rel="alternate" hreflang="en"'));
  });

  test("language switcher links EN to /en/ on a page with no EN alternate", () => {
    const html = b.read("ueber-uns.html");
    assert.ok(html.includes('class="site-lang-switch"'));
    // EN link falls back to en home
    assert.match(html, /href="\/en\/"[^>]*hreflang="en"/);
  });

  test("en/index.html has no link to /en/about-us (missing page)", () => {
    const html = b.read("en/index.html");
    assert.ok(!html.includes('/en/about-us'));
  });

  test("404 pages exist per language with correct lang", () => {
    const de404 = b.read("404.html");
    const es404 = b.read("es/404.html");
    assert.ok(de404.includes('<html lang="de"'), de404.slice(0, 200));
    assert.ok(es404.includes('<html lang="es"'), es404.slice(0, 200));
  });

  test("sitemap contains xhtml links for ueber-uns and no 404", () => {
    const xml = b.read("sitemap.xml");
    assert.ok(xml.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'));
    assert.ok(xml.includes('href="https://taller.example/ueber-uns"'));
    // Every language's page is a <url> of its own, not only an alternate of
    // the default one (Eleventy adds only a pagination's first page to
    // collections unless the template asks for all of them).
    assert.ok(xml.includes("<loc>https://taller.example/ueber-uns</loc>"), xml);
    assert.ok(xml.includes("<loc>https://taller.example/es/quienes-somos</loc>"), xml);
    assert.ok(xml.includes('hreflang="x-default"'));
    assert.ok(!xml.includes("/404"));
  });
});
