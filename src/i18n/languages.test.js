import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveLanguages, resolveI18n, pagePath, pageFile } from "./languages.js";

describe("resolveLanguages", () => {
  it("empty config defaults to es and single language", () => {
    const r = resolveLanguages({});
    assert.equal(r.default, "es");
    assert.deepEqual(r.codes, ["es"]);
  });

  it("unknown default falls back to es", () => {
    const r = resolveLanguages({ defaultLanguage: "xx", siteLanguages: "de,en" });
    assert.equal(r.default, "es");
    assert.deepEqual(r.codes, ["es", "de", "en"]);
  });

  it("dedupes and ignores unknown codes and keeps default first", () => {
    const r = resolveLanguages({ defaultLanguage: "de", siteLanguages: "es, xx, de, es, en" });
    assert.equal(r.default, "de");
    assert.deepEqual(r.codes, ["de", "es", "en"]);
  });

  it("adds missing default to the front", () => {
    const r = resolveLanguages({ defaultLanguage: "de", siteLanguages: "es,en" });
    assert.deepEqual(r.codes, ["de", "es", "en"]);
  });
});

describe("resolveI18n", () => {
  it("empty config -> default es, codes [es], multi false", () => {
    const r = resolveI18n({});
    assert.equal(r.default, "es");
    assert.equal(r.multi, false);
    assert.deepEqual(r.languages.map((l) => l.code), ["es"]);
  });

  it("de,es,en + default de with only es index translated -> live [de, es]", () => {
    const r = resolveI18n({
      defaultLanguage: "de",
      siteLanguages: "de,es,en",
      translatedTitles: {
        es: { index: true, quienes: false, servicios: false, contacto: false },
        en: { index: false, quienes: false, servicios: false, contacto: false },
      },
    });
    assert.deepEqual(r.languages.map((l) => l.code), ["de", "es"]);
    assert.equal(r.multi, true);
  });

  it("default is always in every pages list and non-default live needs index title", () => {
    const r = resolveI18n({
      defaultLanguage: "es",
      siteLanguages: "es,de",
      translatedTitles: { de: { index: false, quienes: true, servicios: true, contacto: true } },
    });
    // de not live because index not translated
    assert.deepEqual(r.languages.map((l) => l.code), ["es"]);
    assert.equal(r.pages.quienes.some((l) => l.code === "es"), true);
  });

  it("pages.quienes excludes a live language whose quienes title is not translated", () => {
    const r = resolveI18n({
      defaultLanguage: "de",
      siteLanguages: "de,es,en",
      translatedTitles: {
        es: { index: true, quienes: true, servicios: false, contacto: true },
        en: { index: true, quienes: false, servicios: false, contacto: false },
      },
    });
    assert.deepEqual(r.languages.map((l) => l.code), ["de", "es", "en"]);
    assert.deepEqual(r.pages.index.map((l) => l.code), ["de", "es", "en"]);
    assert.deepEqual(r.pages.quienes.map((l) => l.code), ["de", "es"]);
    assert.deepEqual(r.pages.servicios.map((l) => l.code), ["de"]);
    assert.deepEqual(r.pages.contacto.map((l) => l.code), ["de", "es"]);
    assert.deepEqual(r.pages.blog.map((l) => l.code), ["de", "es", "en"]);
    assert.deepEqual(r.pages.legal.map((l) => l.code), ["de", "es", "en"]);
    assert.deepEqual(r.pages.notfound.map((l) => l.code), ["de", "es", "en"]);
  });

  it("language entries carry prefix/label/locale/hreflang/home", () => {
    const r = resolveI18n({
      defaultLanguage: "de",
      siteLanguages: "de,es",
      translatedTitles: { es: { index: true } },
    });
    const es = r.languages.find((l) => l.code === "es");
    assert.equal(es.prefix, "/es");
    assert.equal(es.locale, "es-ES");
    assert.equal(es.hreflang, "es");
    assert.equal(es.home, "/es/");
    const de = r.languages.find((l) => l.code === "de");
    assert.equal(de.prefix, "");
    assert.equal(de.home, "/");
  });
});

describe("pagePath / pageFile", () => {
  it("builds default and prefixed paths", () => {
    assert.equal(pagePath("contacto", "de", "de"), "/kontakt");
    assert.equal(pagePath("index", "es", "de"), "/es/");
    assert.equal(pagePath("index", "de", "de"), "/");
    assert.equal(pageFile("quienes", "es", "de"), "/es/quienes-somos.html");
    assert.equal(pageFile("index", "de", "de"), "/index.html");
    assert.equal(pageFile("notfound", "es", "de"), "/es/404.html");
  });
});
