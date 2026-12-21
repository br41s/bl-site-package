import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// translate.js pulls TRANSLATABLE_CONFIG_KEYS from database.js, which opens
// its DB at import time: point it at a throwaway dir first.
process.env.DB_PATH = join(
  mkdtempSync(join(tmpdir(), "bl-site-translate-")),
  "app.db",
);

const { translateFields } = await import("./translate.js");
const { buildFaqLd } = await import("./structured-data.js");

// Stub only OpenRouter; nothing here talks to anything else.
function stubOpenRouter(handler) {
  const calls = [];
  const realFetch = globalThis.fetch;
  const fetchMock = mock.method(globalThis, "fetch", async (url, opts) => {
    if (typeof url === "string" && url.includes("openrouter.ai")) {
      calls.push({ url, opts });
      return handler(calls.length - 1, opts);
    }
    return realFetch(url, opts);
  });
  return { calls, restore: () => fetchMock.mock.restore() };
}

function completion(content) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  };
}

const baseArgs = {
  from: "es",
  to: "en",
  apiKey: "test-key",
  model: "test-model",
};

describe("translateFields", () => {
  test("parses a well-formed answer and leaves empty fields unsent", async () => {
    const stub = stubOpenRouter(() =>
      completion(
        "<<<title>>>Shopping guide\n<<<excerpt>>>A short summary\n<<<END>>>",
      ),
    );

    const result = await translateFields({
      ...baseArgs,
      fields: { title: "Guía de compras", excerpt: "Un resumen", content: "" },
    });

    assert.deepEqual(result, {
      ok: true,
      fields: {
        title: "Shopping guide",
        excerpt: "A short summary",
        content: "",
      },
    });

    const body = JSON.parse(stub.calls[0].opts.body);
    const user = body.messages.find((m) => m.role === "user").content;
    assert.ok(user.includes("<<<title>>>"), user);
    assert.ok(user.includes("<<<excerpt>>>"), user);
    assert.ok(!user.includes("<<<content>>>"), user);
    stub.restore();
  });

  test("parses an answer wrapped in a code fence", async () => {
    const stub = stubOpenRouter(() =>
      completion("```markdown\n<<<title>>>Shopping guide\n<<<END>>>\n```"),
    );

    const result = await translateFields({
      ...baseArgs,
      fields: { title: "Guía de compras" },
    });

    assert.deepEqual(result, { ok: true, fields: { title: "Shopping guide" } });
    stub.restore();
  });

  test("a missing requested key fails the whole answer as incomplete", async () => {
    const stub = stubOpenRouter(() =>
      completion("<<<title>>>Shopping guide\n<<<END>>>"),
    );

    const result = await translateFields({
      ...baseArgs,
      fields: { title: "Guía", excerpt: "Resumen" },
    });

    assert.deepEqual(result, { ok: false, error: "incomplete_translation" });
    stub.restore();
  });

  test("classifies upstream failures and timeouts, and never throws", async () => {
    const failing = stubOpenRouter(() => ({
      ok: false,
      status: 500,
      text: async () => "",
    }));
    assert.deepEqual(
      await translateFields({ ...baseArgs, fields: { title: "Guía" } }),
      { ok: false, error: "upstream_500" },
    );
    failing.restore();

    const timingOut = stubOpenRouter(() => {
      throw new DOMException("The operation timed out", "TimeoutError");
    });
    assert.deepEqual(
      await translateFields({ ...baseArgs, fields: { title: "Guía" } }),
      { ok: false, error: "timeout" },
    );
    timingOut.restore();

    const broken = stubOpenRouter(() => {
      throw new Error("socket hang up");
    });
    assert.deepEqual(
      await translateFields({ ...baseArgs, fields: { title: "Guía" } }),
      { ok: false, error: "network_error" },
    );
    broken.restore();
  });

  test("keeps OpenRouter's own reason for a refusal", async () => {
    const refused = stubOpenRouter(() => ({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ error: { message: "prohibited due to a violation of provider Terms Of Service" } }),
    }));
    assert.deepEqual(
      await translateFields({ ...baseArgs, fields: { title: "Guía" } }),
      { ok: false, error: "upstream_403", detail: "prohibited due to a violation of provider Terms Of Service" },
    );
    refused.restore();
  });

  test("sends model, a capped output and both FAQ headings in the system prompt", async () => {
    const stub = stubOpenRouter(() =>
      completion("<<<title>>>Einkaufsratgeber\n<<<END>>>"),
    );

    await translateFields({
      ...baseArgs,
      to: "de",
      fields: { title: "Guía de compras" },
    });

    const body = JSON.parse(stub.calls[0].opts.body);
    assert.equal(body.model, "test-model");
    assert.equal(body.max_tokens, 16000);
    const system = body.messages.find((m) => m.role === "system").content;
    assert.ok(system.includes("Preguntas frecuentes"), system);
    assert.ok(system.includes("Häufige Fragen"), system);
    stub.restore();
  });
});

describe("FAQ headings per language", () => {
  const block = (heading) =>
    `${heading}\n\n### ¿Pregunta uno?\n\nRespuesta uno.\n\n### ¿Pregunta dos?\n\nRespuesta dos.`;

  test("buildFaqLd recognises the Spanish, German and English headings", () => {
    for (const heading of [
      "## Preguntas frecuentes",
      "## Häufig gestellte Fragen",
      "## Frequently asked questions",
    ]) {
      const ld = buildFaqLd(block(heading));
      assert.equal(ld?.["@type"], "FAQPage", heading);
      assert.equal(ld.mainEntity.length, 2, heading);
    }
  });
});
