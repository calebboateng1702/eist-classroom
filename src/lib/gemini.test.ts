import assert from "node:assert/strict";
import test from "node:test";
import { generateGeminiText } from "./gemini";

test("retries one temporary Gemini 503 and returns the successful response", async () => {
  const previousApiKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  let requests = 0;
  process.env.GEMINI_API_KEY = "test-api-key";
  globalThis.fetch = async () => {
    requests += 1;
    if (requests === 1) {
      return new Response(null, { status: 503 });
    }

    return Response.json({
      candidates: [{ content: { parts: [{ text: "generated draft" }] } }],
    });
  };

  try {
    const result = await generateGeminiText({
      systemInstruction: "Write a draft.",
      prompt: "Create one example.",
      maxOutputTokens: 100,
    });

    assert.equal(result, "generated draft");
    assert.equal(requests, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = previousApiKey;
    }
  }
});
