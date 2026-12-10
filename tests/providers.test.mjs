// Claude / OpenAI adapters and the shared retry loop, with fetch mocked. Run with: npm test
import assert from "node:assert/strict";
import test from "node:test";
import { claudeStructured, classifyClaude } from "../src/lib/providers/claude.ts";
import { openaiStructured, toStrictSchema, classifyOpenAI } from "../src/lib/providers/openai.ts";
import { AiError, HttpError, runWithFallback } from "../src/lib/providers/retry.ts";
import { modelChain } from "../src/lib/providers/meta.ts";

const FAST = { baseDelayMs: 1, maxDelayMs: 2, log: () => {} };
const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    items: { type: "array", items: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  },
  required: ["title"],
};
const REQ = { system: "sys", schema: SCHEMA, schemaName: "save_recipe", text: "hello", images: [{ data: "AAAA", mimeType: "image/png" }] };

function mockFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url), init, body });
    const [status, payload, headers] = await handler({ url: String(url), init, body, n: calls.length });
    return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), { status, headers });
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

test("modelChain puts the preferred model first without duplicates", () => {
  assert.deepEqual(modelChain("openai", "gpt-4o"), ["gpt-4o", "gpt-4o-mini"]);
  assert.equal(modelChain("claude")[0], "claude-sonnet-5-5");
  assert.ok(modelChain("claude").includes("claude-haiku-4-5"));
});

test("Claude: sends browser headers, forced tool use and image blocks; returns tool input", async () => {
  const m = mockFetch(() => [200, { content: [{ type: "tool_use", name: "save_recipe", input: { title: "עוגה" } }] }]);
  try {
    const res = await claudeStructured({ apiKey: " sk-ant-xyz " }, REQ, FAST);
    assert.deepEqual(res.data, { title: "עוגה" });
    assert.equal(res.model, "claude-sonnet-5-5");
    const { url, init, body } = m.calls[0];
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    assert.equal(init.headers["x-api-key"], "sk-ant-xyz");
    assert.equal(init.headers["anthropic-dangerous-direct-browser-access"], "true");
    assert.equal(init.headers["anthropic-version"], "2023-06-01");
    assert.deepEqual(body.tool_choice, { type: "tool", name: "save_recipe" });
    assert.deepEqual(body.tools[0].input_schema, SCHEMA);
    assert.equal(body.system, "sys");
    assert.deepEqual(body.messages[0].content[0], { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } });
    assert.deepEqual(body.messages[0].content[1], { type: "text", text: "hello" });
  } finally {
    m.restore();
  }
});

test("Claude: falls back to the next model on 404 and retries 529", async () => {
  const m = mockFetch(({ body, n }) => {
    if (body.model === "claude-sonnet-5-5") return [404, { error: { type: "not_found_error" } }];
    if (n === 2) return [529, { error: { type: "overloaded_error" } }];
    return [200, { content: [{ type: "tool_use", name: "save_recipe", input: { title: "x" } }] }];
  });
  try {
    const res = await claudeStructured({ apiKey: "sk-ant-1" }, REQ, FAST);
    assert.equal(res.model, "claude-haiku-5-5");
    assert.deepEqual(m.calls.map((c) => c.body.model), ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-haiku-5-5"]);
  } finally {
    m.restore();
  }
});

test("Claude: invalid key stops immediately", async () => {
  const m = mockFetch(() => [401, { error: { type: "authentication_error" } }]);
  try {
    await assert.rejects(claudeStructured({ apiKey: "sk-ant-bad" }, REQ, FAST), (e) => e instanceof AiError && e.kind === "invalid_key");
    assert.equal(m.calls.length, 1);
  } finally {
    m.restore();
  }
});

test("Claude: missing key and low credit", async () => {
  await assert.rejects(claudeStructured({ apiKey: "" }, REQ, FAST), (e) => e.kind === "missing_key");
  assert.equal(
    classifyClaude(new HttpError(400, '{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}')).kind,
    "quota_exceeded",
  );
  assert.equal(classifyClaude(new HttpError(400, '{"error":{"message":"image too large"}}')).kind, "bad_request");
  assert.equal(classifyClaude(new TypeError("Failed to fetch")).kind, "overloaded");
});

test("OpenAI: strict json_schema, data-URL images, parses content", async () => {
  const m = mockFetch(() => [200, { choices: [{ message: { content: '{"title":"סלט","items":[]}' }, finish_reason: "stop" }] }]);
  try {
    const res = await openaiStructured({ apiKey: "sk-test" }, REQ, FAST);
    assert.deepEqual(res.data, { title: "סלט", items: [] });
    assert.equal(res.model, "gpt-4o-mini");
    const { url, init, body } = m.calls[0];
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.equal(init.headers.authorization, "Bearer sk-test");
    assert.equal(body.response_format.type, "json_schema");
    assert.equal(body.response_format.json_schema.strict, true);
    assert.equal(body.messages[0].role, "system");
    assert.equal(body.messages[1].content[0].image_url.url, "data:image/png;base64,AAAA");
  } finally {
    m.restore();
  }
});

test("OpenAI: toStrictSchema requires every property and forbids extras, deeply", () => {
  const s = toStrictSchema(SCHEMA);
  assert.deepEqual(s.required, ["title", "items"]);
  assert.equal(s.additionalProperties, false);
  assert.equal(s.properties.items.items.additionalProperties, false);
  assert.deepEqual(s.properties.items.items.required, ["name"]);
  assert.equal(SCHEMA.additionalProperties, undefined, "input not mutated");
});

test("OpenAI: insufficient_quota is not retried; plain 429 is", async () => {
  assert.equal(classifyOpenAI(new HttpError(429, '{"error":{"code":"insufficient_quota"}}')).kind, "quota_exceeded");
  const c = classifyOpenAI(new HttpError(429, '{"error":{"code":"rate_limit_exceeded"}}'));
  assert.equal(c.kind, "rate_limited");
  assert.equal(c.retry, true);

  const m = mockFetch(() => [429, { error: { code: "insufficient_quota" } }]);
  try {
    await assert.rejects(openaiStructured({ apiKey: "sk-test" }, REQ, FAST), (e) => e.kind === "quota_exceeded");
    assert.equal(m.calls.length, 1);
  } finally {
    m.restore();
  }
});

test("runWithFallback reports the most actionable failure after exhausting models", async () => {
  let n = 0;
  await assert.rejects(
    runWithFallback(
      ["a", "b"],
      async (model) => {
        n++;
        throw model === "a" ? new HttpError(404, "") : new HttpError(503, "");
      },
      classifyOpenAI,
      FAST,
    ),
    (e) => e instanceof AiError && e.kind === "overloaded" && e.attempts.length === 4,
  );
  assert.equal(n, 4); // a once (404 → fallback), b three times (last model)
});
