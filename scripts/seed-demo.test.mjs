import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseArgs,
  diffTexts,
  planPosts,
  resolvePostLang,
  buildTranslationTexts,
  defaultLanguageMismatch,
  renderImage,
  predictedUploadUrl,
  backupFileName,
} from "./seed-demo.mjs";
import { buildFaqLd } from "../src/content/structured-data.js";
import { DEMO, SITE_LANGUAGES, DEFAULT_LANGUAGE } from "./seed-demo-content.mjs";

// Copy of TRANSLATABLE_CONFIG_KEYS from src/db/database.js. It is not imported
// from there because importing that module opens the site's SQLite database
// (better-sqlite3 is opened at module load). Instead the fixture test below
// reads the source as text and fails if this copy drifts from it.
const TRANSLATABLE_CONFIG_KEYS = [
  "sector",
  "biz_hours",
  "servicios_blocks",
  "page_index_title",
  "page_index_subtitle",
  "page_index_desc",
  "page_index_body",
  "page_index_highlights",
  "page_index_image_alt",
  "page_quienes_title",
  "page_quienes_subtitle",
  "page_quienes_desc",
  "page_quienes_image_alt",
  "page_servicios_title",
  "page_servicios_subtitle",
  "page_servicios_desc",
  "page_servicios_image_alt",
  "page_contacto_title",
  "page_contacto_subtitle",
  "page_contacto_desc",
  "page_contacto_image_alt",
  "page_blog_title",
  "page_blog_subtitle",
];

function usageThrows(fn, pattern) {
  assert.throws(fn, (err) => {
    assert.equal(err.code, "USAGE");
    if (pattern) assert.match(err.message, pattern);
    return true;
  });
}

// The page images of the Spanish source (the logo's alt is not translatable).
function esPageImageKeys() {
  return DEMO.es.images.filter((spec) => spec.key !== "logo").map((spec) => spec.key);
}

function post(fields) {
  return {
    content: "body",
    excerpt: "excerpt",
    status: "published",
    cta_url: null,
    cta_label: null,
    image_url: "/uploads/i.webp",
    image_alt: "alt",
    badges: "tag",
    lang: null,
    translation_of: null,
    ...fields,
  };
}

test("parseArgs: URL required (usage error)", () => {
  usageThrows(() => parseArgs([]), /falta la URL/);
});

test("parseArgs: --write flag, trailing slash stripped, no per-language flag", () => {
  const out = parseArgs(["https://example.test/", "--write"]);
  assert.equal(out.baseUrl, "https://example.test");
  assert.equal(out.write, true);
  assert.deepEqual(Object.keys(out).sort(), ["baseUrl", "write"]);
});

test("parseArgs: --lang es is now an unknown flag (every language is seeded)", () => {
  usageThrows(() => parseArgs(["https://example.test", "--lang", "es"]), /flag desconocida/);
});

test("parseArgs: --lang=de is an unknown flag", () => {
  usageThrows(() => parseArgs(["https://example.test", "--lang=de"]), /flag desconocida/);
});

test("parseArgs: unknown flag → usage error", () => {
  usageThrows(() => parseArgs(["https://example.test", "--nope"]), /flag desconocida/);
});

test("diffTexts: equal values → unchanged; null current → changed; different → changed", () => {
  const current = { a: "1", b: null, c: "old" };
  const target = { a: "1", b: "now", c: "new", d: "added" };
  const { changed, unchanged } = diffTexts(current, target);
  assert.deepEqual(unchanged, ["a"]);
  assert.deepEqual(changed, { b: "now", c: "new", d: "added" });
});

test("diffTexts: null current marks everything changed", () => {
  const { changed, unchanged } = diffTexts(null, { a: "x" });
  assert.deepEqual(unchanged, []);
  assert.deepEqual(changed, { a: "x" });
});

test("resolvePostLang: NULL/empty is the default language, others are kept", () => {
  assert.equal(resolvePostLang({ lang: null }), DEFAULT_LANGUAGE);
  assert.equal(resolvePostLang({ lang: "" }), DEFAULT_LANGUAGE);
  assert.equal(resolvePostLang({}), DEFAULT_LANGUAGE);
  assert.equal(resolvePostLang({ lang: "de" }), "de");
});

test("planPosts: missing → create; same → unchanged; content differs → update; extra existing → leftAlone", () => {
  const demo = [
    post({ title: "A" }),
    post({ title: "B", content: "body-b-new" }),
    post({ title: "C" }),
  ];
  const existing = [
    { id: 10, ...post({ title: "A" }) },
    { id: 11, ...post({ title: "B", content: "body-b-old" }) },
    { id: 99, ...post({ title: "Legacy" }) },
  ];
  const plan = planPosts(existing, demo, DEFAULT_LANGUAGE);
  assert.deepEqual(plan.create.map((p) => p.title), ["C"]);
  assert.deepEqual(plan.update.map((u) => ({ id: u.id, title: u.post.title })), [{ id: 11, title: "B" }]);
  assert.deepEqual(plan.unchanged.map((p) => p.title), ["A"]);
  assert.deepEqual(plan.leftAlone.map((p) => p.title), ["Legacy"]);
});

test("planPosts: idempotent after creation (existing = demo posts with ids)", () => {
  const demo = [
    post({ title: "A", cta_url: "/contacto", cta_label: "Pide cita" }),
    post({ title: "B" }),
  ];
  const existing = [
    { id: 1, ...demo[0] },
    { id: 2, ...demo[1] },
  ];
  const plan = planPosts(existing, demo, DEFAULT_LANGUAGE);
  assert.deepEqual(plan.create, []);
  assert.deepEqual(plan.update, []);
  assert.equal(plan.unchanged.length, 2);
  assert.deepEqual(plan.leftAlone, []);
});

test("planPosts: a German post is not matched for es even with the same title", () => {
  const esDemo = [post({ title: "Título" })];
  const german = { id: 2, ...post({ title: "Título", lang: "de", translation_of: 1 }) };

  // With only the German row present, the Spanish post must still be created.
  const noEs = planPosts([german], esDemo, "es");
  assert.deepEqual(noEs.create.map((p) => p.title), ["Título"]);
  assert.deepEqual(noEs.unchanged, []);
  assert.deepEqual(noEs.leftAlone, []);

  // With both, es matches only the Spanish row and leaves the German one to
  // its own language's plan.
  const both = planPosts([{ id: 1, ...post({ title: "Título" }) }, german], esDemo, "es");
  assert.deepEqual(both.create, []);
  assert.deepEqual(both.update, []);
  assert.deepEqual(both.unchanged.map((p) => p.title), ["Título"]);
  assert.deepEqual(both.leftAlone, []);

  const dePlan = planPosts([german], [{ ...post({ title: "Título", lang: "de", translation_of: 1 }) }], "de");
  assert.equal(dePlan.create.length, 0);
  assert.equal(dePlan.unchanged.length, 1);
});

test("planPosts: translation present and equal → unchanged; translation_of differs → update", () => {
  const deDemo = post({ title: "Titel", lang: "de", translation_of: 1 });
  const existing = [{ id: 2, ...deDemo }];

  const same = planPosts(existing, [deDemo], "de");
  assert.deepEqual(same.create, []);
  assert.deepEqual(same.update, []);
  assert.equal(same.unchanged.length, 1);

  const changed = planPosts(existing, [{ ...deDemo, translation_of: 99 }], "de");
  assert.deepEqual(changed.update.map((u) => u.id), [2]);

  const relang = planPosts(existing, [{ ...deDemo, lang: "en" }], "de");
  assert.deepEqual(relang.update.map((u) => u.id), [2]);
});

test("planPosts: idempotent in every language after creating everything", () => {
  const esDemo = [post({ title: "Uno" }), post({ title: "Dos", cta_url: "https://example.test/contacto", cta_label: "Pide cita" })];
  const existing = [
    { id: 1, ...esDemo[0] },
    { id: 2, ...esDemo[1] },
    { id: 3, ...post({ title: "Eins", lang: "de", translation_of: 1 }) },
    { id: 4, ...post({ title: "Zwei", lang: "de", translation_of: 2 }) },
    { id: 5, ...post({ title: "One", lang: "en", translation_of: 1 }) },
    { id: 6, ...post({ title: "Two", lang: "en", translation_of: 2 }) },
  ];
  const plans = {
    es: planPosts(existing, esDemo, "es"),
    de: planPosts(existing, [existing[2], existing[3]], "de"),
    en: planPosts(existing, [existing[4], existing[5]], "en"),
  };
  for (const [lang, plan] of Object.entries(plans)) {
    assert.deepEqual(plan.create, [], `${lang}: nothing to create`);
    assert.deepEqual(plan.update, [], `${lang}: nothing to update`);
    assert.equal(plan.unchanged.length, 2, `${lang}: both posts match`);
    assert.deepEqual(plan.leftAlone, [], `${lang}: no stray posts`);
  }
});

test("renderImage returns a PNG buffer (PNG signature) and is deterministic", async () => {
  const spec = {
    key: "test",
    alt: "test image",
    palette: ["#e8f4f6", "#1f4e5f", "#1f7a8c"],
    motif: "wheel",
    label: "Test",
  };
  const a = await renderImage(spec);
  const b = await renderImage(spec);
  assert.ok(Buffer.isBuffer(a));
  assert.deepEqual([...a.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual(a, b);
});

test("backupFileName contains the host and no ':' characters", () => {
  const name = backupFileName("https://cliente.biglobster.top", new Date("2026-12-09T10:11:12.000Z"));
  assert.match(name, /cliente\.biglobster\.top/);
  assert.doesNotMatch(name, /:/);
  assert.ok(name.endsWith(".json"));
});

test("content: es is the default language and the source of every translation", () => {
  assert.equal(DEFAULT_LANGUAGE, "es");
  assert.deepEqual(SITE_LANGUAGES, ["es", "de", "en"]);
  assert.ok(DEMO.es);
  for (const lang of SITE_LANGUAGES) {
    assert.ok(DEMO[lang], `missing DEMO.${lang}`);
  }
});

test("content sanity: es structure and safety", () => {
  const es = DEMO.es;
  assert.ok(es);
  const requiredTextKeys = [
    "site_style", "accent_color", "hero_game", "radius_style", "theme_default",
    "biz_city", "biz_region", "biz_country", "biz_street", "biz_postal_code",
    "biz_type", "biz_hours", "biz_price_range", "biz_phone",
    "legal_name", "legal_id", "legal_address", "legal_email",
    "page_index_title", "page_index_subtitle", "page_index_desc", "page_index_highlights", "page_index_body",
    "page_quienes_title", "page_quienes_subtitle", "page_quienes_desc",
    "page_servicios_title", "page_servicios_subtitle", "page_servicios_desc",
    "page_contacto_title", "page_contacto_subtitle", "page_contacto_desc",
    "page_blog_title", "page_blog_subtitle",
    "servicios_blocks",
  ];
  for (const k of requiredTextKeys) {
    assert.ok(Object.hasOwn(es.texts, k), `missing texts key: ${k}`);
  }

  const highlights = es.texts.page_index_highlights.split("\n");
  assert.equal(highlights.length, 3);
  assert.ok(es.texts.biz_hours.length <= 40);

  const serv = es.texts.page_servicios_desc;
  assert.ok(serv.includes("## Preguntas frecuentes"));
  const faqIndex = serv.indexOf("## Preguntas frecuentes");
  const faqPart = serv.slice(faqIndex);
  const questionCount = (faqPart.match(/^### .+\?/gm) || []).length;
  assert.ok(questionCount >= 4, `expected >=4 FAQ questions, got ${questionCount}`);

  assert.equal(es.posts.length, 4);
  const titles = es.posts.map((p) => p.title);
  assert.equal(new Set(titles).size, titles.length);

  const postWithFaq = es.posts.find((p) => p.content.includes("## Preguntas frecuentes"));
  assert.ok(postWithFaq, "one post must have an FAQ block");
  const postFaqQuestions = (postWithFaq.content.slice(postWithFaq.content.indexOf("## Preguntas frecuentes")).match(/^### .+\?/gm) || []).length;
  assert.ok(postFaqQuestions >= 2);

  const postWithCta = es.posts.find((p) => p.cta_url === "/contacto" && p.cta_label === "Pide cita");
  assert.ok(postWithCta, "one post must have CTA to /contacto");

  for (const p of es.posts) {
    assert.ok(p.excerpt.length <= 200, `excerpt too long: ${p.title}`);
    assert.ok(p.badges && p.badges.length > 0);
    assert.ok(p.imageKey);
    assert.ok(es.postImages.find((i) => i.key === p.imageKey), `missing image spec for ${p.imageKey}`);
  }

  const allowedIcons = new Set([
    "printer", "file", "megaphone", "monitor", "shirt", "desk", "box", "truck",
    "star", "shield", "chat", "pencil", "search", "chart", "globe", "refresh",
    "compass", "tag", "rocket", "sparkle", "check", "cart", "mail", "phone",
  ]);
  const blocks = JSON.parse(es.texts.servicios_blocks);
  assert.ok(Array.isArray(blocks.overview));
  for (const icon of blocks.overview) {
    assert.ok(allowedIcons.has(icon), `icon not allowed: ${icon}`);
  }

  assertNoForbiddenContact(es);
});

test("fixture: TRANSLATABLE_CONFIG_KEYS copy matches src/db/database.js", () => {
  const source = readFileSync(new URL("../src/db/database.js", import.meta.url), "utf8");
  const match = source.match(/export const TRANSLATABLE_CONFIG_KEYS = \[([\s\S]*?)\];/);
  assert.ok(match, "TRANSLATABLE_CONFIG_KEYS not found in src/db/database.js");
  const fromSource = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(TRANSLATABLE_CONFIG_KEYS, fromSource);
});

test("content: de and en carry every translatable Spanish value and the same structure", () => {
  const translatable = new Set(TRANSLATABLE_CONFIG_KEYS);
  const esTextKeys = Object.keys(DEMO.es.texts);
  // sector is written by /setup in Spanish, and it is translatable.
  const esTranslatableKeys = new Set([
    ...esTextKeys.filter((k) => translatable.has(k)),
    "sector",
    ...esPageImageKeys().map((k) => `${k}_alt`),
  ]);

  for (const lang of SITE_LANGUAGES.filter((l) => l !== DEFAULT_LANGUAGE)) {
    const t = DEMO[lang];

    for (const key of Object.keys(t.texts)) {
      assert.ok(translatable.has(key), `${lang}: "${key}" is not a translatable config key`);
    }
    const all = buildTranslationTexts(t);
    for (const key of Object.keys(all)) {
      assert.ok(translatable.has(key), `${lang}: "${key}" is not a translatable config key`);
    }
    for (const key of esTranslatableKeys) {
      assert.ok(all[key] && all[key].trim(), `${lang}: missing translation for "${key}"`);
    }
    for (const key of esPageImageKeys()) {
      assert.equal(all[`${key}_alt`], t.imageAlts[key]);
      assert.ok(t.imageAlts[key], `${lang}: missing image alt for "${key}"`);
    }

    assert.equal(t.texts.page_index_highlights.split("\n").length, 3, `${lang}: exactly 3 highlights`);
    assert.ok(t.texts.biz_hours.length <= 40, `${lang}: biz_hours too long`);
    assert.equal(t.texts.servicios_blocks, DEMO.es.texts.servicios_blocks, `${lang}: same servicios blocks`);
    assert.match(t.texts.page_index_title, /\*/);
    assert.ok(t.texts.page_quienes_desc.includes("### "), `${lang}: quienes needs its ### sections`);
    assert.ok(
      t.texts.page_quienes_desc.includes(
        lang === "de" ? "— eine Kundin aus dem Viertel" : "— a customer from the neighbourhood",
      ),
      `${lang}: testimonial attribution`,
    );
    assert.ok(
      t.texts.page_index_desc.includes(lang === "de" ? "Demo-Website" : "demo website"),
      `${lang}: says it is a fictitious demo business`,
    );

    // The FAQ must be one the platform's parser recognises (the same one the
    // accordion and the FAQPage JSON-LD use), in the page's own language.
    const servFaq = buildFaqLd(t.texts.page_servicios_desc);
    assert.ok(servFaq, `${lang}: servicios needs an FAQ the parser recognises`);
    assert.ok(servFaq.mainEntity.length >= 4, `${lang}: expected >=4 FAQ questions`);
    assert.ok(!t.texts.page_servicios_desc.includes("## FAQ"), `${lang}: FAQ heading in the page's language`);

    assert.equal(t.posts.length, 4, `${lang}: 4 translated posts`);
    const esTitles = new Set(DEMO.es.posts.map((p) => p.title));
    const translates = t.posts.map((p) => p.translates);
    assert.equal(new Set(translates).size, translates.length, `${lang}: each translates a different post`);
    assert.deepEqual(new Set(translates), esTitles, `${lang}: every Spanish post is translated`);
    for (const p of t.posts) {
      assert.ok(esTitles.has(p.translates), `${lang}: "${p.translates}" is not a Spanish title`);
      assert.ok(p.content && p.excerpt && p.title && p.badges && p.imageAlt);
      assert.ok(p.excerpt.length <= 200, `${lang}: excerpt too long for "${p.title}"`);
    }

    const esFaq = DEMO.es.posts.find((p) => p.content.includes("## Preguntas frecuentes"));
    const faqTranslation = t.posts.find((p) => p.translates === esFaq.title);
    assert.ok(faqTranslation, `${lang}: no translation of the FAQ post`);
    const postFaq = buildFaqLd(faqTranslation.content);
    assert.ok(postFaq && postFaq.mainEntity.length >= 2, `${lang}: the FAQ post keeps a recognised FAQ`);

    const esCta = DEMO.es.posts.find((p) => p.cta_label);
    const ctaTranslation = t.posts.find((p) => p.translates === esCta.title);
    assert.ok(ctaTranslation, `${lang}: no translation of the CTA post`);
    assert.equal(ctaTranslation.cta_label, lang === "de" ? "Termin vereinbaren" : "Book a slot");
    // Only the CTA post carries a label; cta_url travels from the original.
    assert.equal(t.posts.filter((p) => p.cta_label).length, 1);

    assertNoForbiddenContact(t);
  }
});

// No real contact/third-party leaks. Only hola@example.com is allowed.
function assertNoForbiddenContact(value) {
  const strings = [];
  const walk = (v) => {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  for (const s of strings) {
    assert.doesNotMatch(s, /whatsapp|wa\.me/i, `unexpected whatsapp reference: ${s.slice(0, 80)}`);
    // Any @ must be the RFC 2606 reserved address (ignore trailing sentence punctuation).
    const atMatches = s.match(/[^\s@]+@[^\s@]+/g) || [];
    for (const m of atMatches) {
      const clean = m.replace(/[.,;:!?)]+$/g, "").toLowerCase();
      assert.equal(clean, "hola@example.com", `unexpected email: ${m}`);
    }
  }
}

test("defaultLanguageMismatch: empty or Spanish default passes, any other default stops", () => {
  defaultLanguageMismatch({});
  defaultLanguageMismatch({ default_language: "" });
  defaultLanguageMismatch({ default_language: "es" });
  assert.throws(() => defaultLanguageMismatch({ default_language: "de" }), /"de".*no se escribe nada/);
});

test("a dry run predicts the upload URL the server would give each image", async () => {
  // The server names an upload after the hash of its own WebP re-encoding
  // (POST /api/site/upload-image). A dry run that used a placeholder instead
  // reported every image key and every post as changed on a seeded instance.
  const spec = DEMO.es.postImages[0];
  const a = await predictedUploadUrl(await renderImage(spec));
  const b = await predictedUploadUrl(await renderImage(spec));
  assert.match(a, /^\/uploads\/[0-9a-f]+\.webp$/);
  assert.equal(a, b);
  const other = await predictedUploadUrl(await renderImage(DEMO.es.postImages[1]));
  assert.notEqual(a, other);
});
