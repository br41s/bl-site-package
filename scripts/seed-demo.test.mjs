import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseArgs,
  diffTexts,
  planPosts,
  renderImage,
  backupFileName,
} from "./seed-demo.mjs";
import { DEMO } from "./seed-demo-content.mjs";

function usageThrows(fn, pattern) {
  assert.throws(fn, (err) => {
    assert.equal(err.code, "USAGE");
    if (pattern) assert.match(err.message, pattern);
    return true;
  });
}

test("parseArgs: URL required (usage error)", () => {
  usageThrows(() => parseArgs([]), /falta la URL/);
});

test("parseArgs: --write flag, --lang es default, trailing slash stripped", () => {
  const out = parseArgs(["https://example.test/", "--write"]);
  assert.equal(out.baseUrl, "https://example.test");
  assert.equal(out.write, true);
  assert.equal(out.lang, "es");
});

test("parseArgs: --lang es explicit works", () => {
  const out = parseArgs(["https://example.test", "--lang", "es"]);
  assert.equal(out.lang, "es");
});

test("parseArgs: unknown --lang de → usage error", () => {
  usageThrows(() => parseArgs(["https://example.test", "--lang", "de"]), /idioma no soportado/);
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

test("planPosts: missing → create; same → unchanged; content differs → update; extra existing → leftAlone", () => {
  const demo = [
    { title: "A", content: "body-a", excerpt: "ea", status: "published", cta_url: null, cta_label: null, image_url: "/u/a.webp", image_alt: "a", badges: "x" },
    { title: "B", content: "body-b-new", excerpt: "eb", status: "published", cta_url: null, cta_label: null, image_url: "/u/b.webp", image_alt: "b", badges: "y" },
    { title: "C", content: "body-c", excerpt: "ec", status: "published", cta_url: null, cta_label: null, image_url: "/u/c.webp", image_alt: "c", badges: "z" },
  ];
  const existing = [
    { id: 10, title: "A", content: "body-a", excerpt: "ea", status: "published", cta_url: null, cta_label: null, image_url: "/u/a.webp", image_alt: "a", badges: "x" },
    { id: 11, title: "B", content: "body-b-old", excerpt: "eb", status: "published", cta_url: null, cta_label: null, image_url: "/u/b.webp", image_alt: "b", badges: "y" },
    { id: 99, title: "Legacy", content: "old", excerpt: "", status: "published", cta_url: null, cta_label: null, image_url: null, image_alt: null, badges: null },
  ];
  const plan = planPosts(existing, demo);
  assert.deepEqual(plan.create.map((p) => p.title), ["C"]);
  assert.deepEqual(plan.update.map((u) => ({ id: u.id, title: u.post.title })), [{ id: 11, title: "B" }]);
  assert.deepEqual(plan.unchanged.map((p) => p.title), ["A"]);
  assert.deepEqual(plan.leftAlone.map((p) => p.title), ["Legacy"]);
});

test("planPosts: idempotent after creation (existing = demo posts with ids)", () => {
  const demo = [
    { title: "A", content: "body-a", excerpt: "ea", status: "published", cta_url: "/contacto", cta_label: "Pide cita", image_url: "/u/a.webp", image_alt: "a", badges: "x" },
    { title: "B", content: "body-b", excerpt: "eb", status: "published", cta_url: null, cta_label: null, image_url: "/u/b.webp", image_alt: "b", badges: "y" },
  ];
  const existing = [
    { id: 1, ...demo[0] },
    { id: 2, ...demo[1] },
  ];
  const plan = planPosts(existing, demo);
  assert.deepEqual(plan.create, []);
  assert.deepEqual(plan.update, []);
  assert.equal(plan.unchanged.length, 2);
  assert.deepEqual(plan.leftAlone, []);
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

  // No real contact/third-party leaks. Only hola@example.com is allowed.
  const strings = [];
  const walk = (v) => {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(es);
  for (const s of strings) {
    assert.doesNotMatch(s, /whatsapp|wa\.me/i, `unexpected whatsapp reference: ${s.slice(0, 80)}`);
    // Any @ must be the RFC 2606 reserved address (ignore trailing sentence punctuation).
    const atMatches = s.match(/[^\s@]+@[^\s@]+/g) || [];
    for (const m of atMatches) {
      const clean = m.replace(/[.,;:!?)]+$/g, "").toLowerCase();
      assert.equal(clean, "hola@example.com", `unexpected email: ${m}`);
    }
  }
});
