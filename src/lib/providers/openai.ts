/**
 * OpenAI Chat Completions, called directly from the browser.
 * Structured output via response_format json_schema (strict).
 */
import { AiError, HttpError, fetchJson, isNetworkError, runWithFallback, type Classified, type FallbackOptions } from "./retry.ts";
import { modelChain } from "./meta.ts";
import type { ProviderSettings, StructuredRequest, StructuredResult } from "./types.ts";

export const OPENAI_URL = "https://api.openai.com/v1";
export const OPENAI_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/**
 * Strict mode requires every object to list all properties as required and to set
 * additionalProperties: false. Returns a converted deep copy.
 */
export function toStrictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toStrictSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === "properties" && v && typeof v === "object") {
      out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([p, s]) => [p, toStrictSchema(s)]));
    } else {
      out[k] = toStrictSchema(v);
    }
  }
  if (out.type === "object" && out.properties) {
    out.required = Object.keys(out.properties as object);
    out.additionalProperties = false;
  }
  return out;
}

export function classifyOpenAI(err: unknown): Classified {
  if (err instanceof HttpError) {
    const s = err.status;
    const body = err.body.toLowerCase();
    if (s === 401 || s === 403) return { kind: "invalid_key", status: s, retry: false, fallback: false };
    if (s === 404 || /model_not_found|does not exist/.test(body)) return { kind: "model_not_found", status: s, retry: false, fallback: true };
    if (s === 429 && /insufficient_quota|billing|exceeded your current quota/.test(body))
      return { kind: "quota_exceeded", status: s, retry: false, fallback: false };
    if (s === 429) return { kind: "rate_limited", status: s, retry: true, fallback: true, retryAfterMs: err.retryAfterMs };
    if (s === 400 || s === 413) return { kind: "bad_request", status: s, retry: false, fallback: false };
    if (s >= 500) return { kind: "overloaded", status: s, retry: true, fallback: true, retryAfterMs: err.retryAfterMs };
    return { kind: "unknown", status: s, retry: false, fallback: true };
  }
  if (isNetworkError(err)) return { kind: "overloaded", retry: true, fallback: true };
  return { kind: "unknown", retry: false, fallback: true };
}

function headers(apiKey: string): Record<string, string> {
  return { "content-type": "application/json", authorization: `Bearer ${apiKey}` };
}

export async function openaiStructured(
  settings: ProviderSettings,
  req: StructuredRequest,
  opts?: FallbackOptions,
): Promise<StructuredResult> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) throw new AiError("missing_key", "No OpenAI API key saved");

  const userContent: unknown[] = (req.images ?? []).map((img) => ({
    type: "image_url",
    image_url: { url: `data:${img.mimeType};base64,${img.data}`, detail: "high" },
  }));
  userContent.push({ type: "text", text: req.text });
  const schema = toStrictSchema(req.schema);

  const call = async (model: string) => {
    const res = (await fetchJson(
      `${OPENAI_URL}/chat/completions`,
      {
        method: "POST",
        headers: headers(apiKey),
        body: JSON.stringify({
          model,
          temperature: req.temperature ?? 0.2,
          max_tokens: req.maxTokens ?? 8192,
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: userContent },
          ],
          response_format: { type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema } },
        }),
      },
      120_000,
    )) as { choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[] };
    const choice = res.choices?.[0];
    const text = choice?.message?.content;
    if (!text) {
      throw new AiError("blocked", `OpenAI returned no content (${choice?.message?.refusal ?? choice?.finish_reason ?? "empty"})`, undefined, model);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AiError("blocked", `OpenAI returned invalid JSON (${choice?.finish_reason ?? "?"})`, undefined, model);
    }
  };

  const { result, model } = await runWithFallback(modelChain("openai", settings.model), call, classifyOpenAI, {
    log: (m) => console.warn(m.replace("[ai]", "[openai]")),
    ...opts,
  });
  return { data: result, model };
}

export async function openaiListModels(apiKey: string): Promise<string[]> {
  try {
    const res = (await fetchJson(`${OPENAI_URL}/models`, { headers: headers(apiKey.trim()) }, 20_000)) as {
      data?: { id: string }[];
    };
    return (res.data ?? []).map((m) => m.id);
  } catch (err) {
    const c = classifyOpenAI(err);
    throw new AiError(c.kind, err instanceof Error ? err.message : String(err), c.status);
  }
}
