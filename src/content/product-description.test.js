import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { formatDescription } from "./product-description.js";

// Distributor descriptions sometimes carry a link whose href is wrapped in
// stray quotes. Browser and Google resolve that as a relative URL of this
// site, so the repair has to happen here — and before sanitize-html's scheme
// check, which is what keeps a quoted javascript: URL inert.

const HP = "https://www.hp.com/learn/ds/";

describe("formatDescription — quoted hrefs are repaired", () => {
  test("an href wrapped in single quotes keeps only the URL", () => {
    const out = formatDescription(`<a href="'${HP}'">HP</a>`);
    assert.equal(out, `<p><a href="${HP}">HP</a></p>\n`);
  });

  test("a stray slash before the quotes is dropped with them", () => {
    const out = formatDescription(`<a href="/'${HP}'">HP</a>`);
    assert.equal(out, `<p><a href="${HP}">HP</a></p>\n`);
  });

  test("the same repair applies to markdown links", () => {
    const out = formatDescription(`[HP]('${HP}')`);
    assert.equal(out, `<p><a href="${HP}">HP</a></p>\n`);
  });
});

describe("formatDescription — hrefs that need no repair", () => {
  test("a normal link is unchanged", () => {
    const out = formatDescription(`<a href="${HP}">HP</a>`);
    assert.equal(out, `<p><a href="${HP}">HP</a></p>\n`);
  });

  test("an apostrophe in the middle of the URL is not a wrapped href", () => {
    const out = formatDescription(`<a href="https://example.com/l'oreal">L</a>`);
    assert.equal(out, `<p><a href="https://example.com/l'oreal">L</a></p>\n`);
  });
});

describe("formatDescription — the repair never creates a scheme", () => {
  test("a quoted javascript: URL is unwrapped and then rejected", () => {
    const out = formatDescription(`<a href="'javascript:alert(1)'">x</a>`);
    assert.ok(!out.includes("javascript:"), `javascript: survived: ${out}`);
  });

  test("empty input is empty output", () => {
    assert.equal(formatDescription(""), "");
    assert.equal(formatDescription(undefined), "");
  });
});
