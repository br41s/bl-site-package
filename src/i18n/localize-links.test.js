import { test } from "node:test";
import assert from "node:assert/strict";
import { localizeLinks, localizePath } from "./localize-links.js";
import { resolveI18n } from "./languages.js";

const all = { index: true, quienes: true, servicios: true, contacto: true };
const deSite = resolveI18n({ siteLanguages: "de,es,en", defaultLanguage: "de", translatedTitles: { es: all, en: { index: true } } });
const esOnly = resolveI18n({});

test("a German default site turns Spanish slugs into its own", () => {
  const html = '<p><a href="/contacto">x</a> <a href="/servicios/#precios">y</a> <a href="/quienes-somos?a=1">z</a></p>';
  assert.equal(localizeLinks(html, "de", deSite),
    '<p><a href="/kontakt">x</a> <a href="/leistungen#precios">y</a> <a href="/ueber-uns?a=1">z</a></p>');
});

test("a translation links its own language's pages, or the default one's when not built", () => {
  assert.equal(localizeLinks('<a href="/kontakt">k</a>', "es", deSite), '<a href="/es/contacto">k</a>');
  assert.equal(localizeLinks('<a href="/kontakt">k</a>', "en", deSite), '<a href="/kontakt">k</a>');
  assert.equal(localizeLinks('<a href="/blog">b</a>', "en", deSite), '<a href="/en/blog">b</a>');
});

test("a single-language Spanish site and every other link are untouched", () => {
  const html = '<a href="/contacto">a</a><a href="/productos/x">b</a><a href="https://e.com/kontakt">c</a><a href="/contactos">d</a>';
  assert.equal(localizeLinks(html, "es", esOnly), html);
  assert.equal(localizeLinks('<a href="/kontakt">k</a>', "es", esOnly), '<a href="/contacto">k</a>');
});

test("a post's CTA URL follows the same rule as a body link (s-iwo6rc, 2026-12-21)", () => {
  assert.equal(localizePath("/contacto", "de", deSite), "/kontakt");
  assert.equal(localizePath("/contacto", "es", deSite), "/es/contacto");
  assert.equal(localizePath("/contacto/?utm=x#f", "es", deSite), "/es/contacto?utm=x#f");
  assert.equal(localizePath("/contacto", "en", deSite), "/kontakt");
  for (const url of ["/productos/x", "https://e.com/contacto", "//e.com/contacto", "", null, undefined, "mailto:a@b.c"]) {
    assert.equal(localizePath(url, "de", deSite), url);
  }
  assert.equal(localizePath("/contacto", "es", esOnly), "/contacto");
  // An absolute URL on the site's own host (what Site Launch stores) is read by its path.
  const own = "https://www.x.example";
  assert.equal(localizePath("https://x.example/contacto", "de", deSite, own), "/kontakt");
  assert.equal(localizePath("https://x.example/contacto?utm=x#f", "es", deSite, own), "/es/contacto?utm=x#f");
  for (const url of ["https://e.com/contacto", "https://x.example/productos/x", "https://x.example/es/contacto"]) {
    assert.equal(localizePath(url, "es", deSite, own), url);
  }
  assert.equal(localizePath("https://x.example/contacto", "es", esOnly, own), "https://x.example/contacto");
});
