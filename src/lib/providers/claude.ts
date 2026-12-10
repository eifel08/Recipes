/**
 * Claude (Anthropic Messages API), called directly from the browser.
 * Structured output via a forced tool call: the tool's input_schema is the recipe schema.
 */
import { AiError, HttpError, fetchJson, isNetworkError, runWithFallback, type Classified, type FallbackOptions } from "./retry.ts";
import { modelChain } from "./meta.ts";
import type { ProviderSettings, StructuredRequest, StructuredResult } from "./types.ts";

export const ANTHROPIC_URL = "https://api.anthropic.com/v1";

/** Formats Claude accepts for images. */
export const CLAUDE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function headers(apiKey: string): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    // Required for CORS: the key belongs to the user and never leaves their browser except to Anthropic.
    "anthropic-dangerous-direct-browser-access": "true",
  };
}

export function classifyClaude(err: unknown): Classified {
  if (err instanceof HttpError) {
    const s = err.status;
    const body = err.body.toLowerCase();
    if (s === 401 || s === 403) return { kind: "invalid_key", status: s, retry: false, fallback: false };
    if (s === 404) return { kind: "model_not_found", status: s, retry: false, fallback: true };
    if (s === 429) return { kind: "rate_limited", status: s, retry: true, fallback: true, retryAfterMs: err.retryAfterMs };
    if (s === 402 || (s === 400 && /credit balance|billing|purchase credits/.test(body)))
      return { kind: "quota_exceeded", status: s, retry: false, fallback: false };
    if (s === 400 && /model/.test(body) && /not (found|supported|available)|invalid model/.test(body))
      return { kind: "model_not_found", status: s, retry: false, fallback: true };
    if (s === 400 || s === 413) return { kind: "bad_request", status: s, retry: false, fallback: false };
    if (s === 529 || s >= 500) return { kind: "overloaded", status: s, retry: true, fallback: true, retryAfterMs: err.retryAfterMs };
    return { kind: "unknown", status: s, retry: false, fallback: true };
  }
  if (isNetworkError(err)) return { kind: "overloaded", retry: true, fallback: true };
  return { kind: "unknown", retry: false, fallback: true };
}

interface ClaudeContentBlock {
  type: string;
  name?: string;
  input?: unknown;
  text?: string;
}

export async function claudeStructured(
  settings: ProviderSettings,
  req: StructuredRequest,
  opts?: FallbackOptions,
): Promise<StructuredResult> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) throw new AiError("missing_key", "No Anthropic API key saved");

  const content: unknown[] = (req.images ?? []).map((img) => ({
    type: "image",
    source: { type: "base64", media_type: img.mimeType, data: img.data },
  }));
  content.push({ type: "text", text: req.text });

  const call = async (model: string) => {
    const res = (await fetchJson(
      `${ANTHROPIC_URL}/messages`,
      {
        method: "POST",
        headers: headers(apiKey),
        body: JSON.stringify({
          model,
          max_tokens: req.maxTokens ?? 8192,
          temperature: req.temperature ?? 0.2,
          system: req.system,
          tools: [
            {
              name: req.schemaName,
              description: "Save the extracted result. Always call this tool exactly once.",
              input_schema: req.schema,
            },
          ],
          tool_choice: { type: "tool", name: req.schemaName },
          messages: [{ role: "user", content }],
        }),
      },
      120_000,
    )) as { content?: ClaudeContentBlock[]; stop_reason?: string };
    const block = res.content?.find((b) => b.type === "tool_use" && b.name === req.schemaName);
    if (!block || block.input == null || typeof block.input !== "object") {
      throw new AiError("blocked", `Claude returned no structured result (${res.stop_reason ?? "no tool_use"})`, undefined, model);
    }
    return block.input;
  };

  const { result, model } = await runWithFallback(modelChain("claude", settings.model), call, classifyClaude, {
    log: (m) => console.warn(m.replace("[ai]", "[claude]")),
    ...opts,
  });
  return { data: result, model };
}

/** Checks the key by listing models. Returns the model ids available. */
export async function claudeListModels(apiKey: string): Promise<string[]> {
  try {
    const res = (await fetchJson(`${ANTHROPIC_URL}/models?limit=100`, { headers: headers(apiKey.trim()) }, 20_000)) as {
      data?: { id: string }[];
    };
    return (res.data ?? []).map((m) => m.id);
  } catch (err) {
    const c = classifyClaude(err);
    throw new AiError(c.kind, err instanceof Error ? err.message : String(err), c.status);
  }
}
