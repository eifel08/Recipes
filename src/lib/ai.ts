"use client";

/**
 * Unified AI service: one entry point for structured generation, whatever the
 * provider the user picked in Settings (Claude, Gemini or OpenAI).
 * Every call goes straight from the browser to the provider with the user's own key.
 */
import { GeminiError, generateWithFallback, getModelReport } from "./gemini";
import { claudeListModels, claudeStructured, CLAUDE_IMAGE_TYPES } from "./providers/claude";
import { openaiListModels, openaiStructured, OPENAI_IMAGE_TYPES } from "./providers/openai";
import { PROVIDERS, modelChain, type Provider } from "./providers/meta";
import { AiError, type AiErrorKind } from "./providers/retry";
import type { StructuredRequest, StructuredResult } from "./providers/types";
import type { AiSettings } from "./settings";

export { AiError, PROVIDERS, type AiErrorKind, type Provider };

const GEMINI_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

export function supportedImageTypes(provider: Provider): Set<string> {
  return provider === "claude" ? CLAUDE_IMAGE_TYPES : provider === "openai" ? OPENAI_IMAGE_TYPES : GEMINI_IMAGE_TYPES;
}

/** The active provider's key and preferred model. */
export function activeCredentials(settings: AiSettings) {
  const provider = settings.provider;
  return { provider, apiKey: settings.keys[provider]?.trim() ?? "", model: settings.models[provider]?.trim() ?? "" };
}

export function hasActiveKey(settings: AiSettings): boolean {
  return Boolean(activeCredentials(settings).apiKey);
}

/** Generates a JSON object matching `req.schema` with the active provider. Throws AiError. */
export async function generateStructured(settings: AiSettings, req: StructuredRequest): Promise<StructuredResult & { provider: Provider }> {
  const { provider, apiKey, model } = activeCredentials(settings);
  if (!apiKey) throw new AiError("missing_key", `No ${PROVIDERS[provider].name} API key saved`);

  if (provider === "claude") return { provider, ...(await claudeStructured({ apiKey, model }, req)) };
  if (provider === "openai") return { provider, ...(await openaiStructured({ apiKey, model }, req)) };

  // Gemini keeps its own SDK integration with live model discovery and fallback.
  try {
    const parts: ({ inlineData: { data: string; mimeType: string } } | { text: string })[] = (req.images ?? []).map(
      (img) => ({ inlineData: { data: img.data, mimeType: img.mimeType } }),
    );
    parts.push({ text: req.text });
    const res = await generateWithFallback(
      { apiKey, model },
      {
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: req.system,
          responseMimeType: "application/json",
          responseJsonSchema: req.schema,
          temperature: req.temperature ?? 0.2,
        },
      },
    );
    let data: unknown;
    try {
      data = JSON.parse(res.text);
    } catch {
      throw new AiError("blocked", "Gemini returned invalid JSON", undefined, res.model);
    }
    return { provider, data, model: res.model };
  } catch (err) {
    if (err instanceof GeminiError) throw new AiError(err.kind, err.message, err.status, err.model, err.attempts);
    throw err;
  }
}

export interface ProviderTestResult {
  /** Models the app will try, in order, that this key can use (best effort). */
  chain: string[];
  /** Total models visible to the key. */
  available: number;
}

/** Validates a key (cheap: lists models; no tokens spent). Throws AiError. */
export async function testProvider(provider: Provider, apiKey: string, model?: string): Promise<ProviderTestResult> {
  apiKey = apiKey.trim();
  if (!apiKey) throw new AiError("missing_key", "No key");
  try {
    if (provider === "gemini") {
      const report = await getModelReport({ apiKey, model }, true);
      const available = "generateContentModels" in report.catalog ? (report.catalog.generateContentModels?.length ?? 0) : 0;
      return { chain: report.chain, available };
    }
    const ids = provider === "claude" ? await claudeListModels(apiKey) : await openaiListModels(apiKey);
    const have = new Set(ids);
    const wanted = modelChain(provider, model);
    const chain = wanted.filter((m) => have.has(m));
    return { chain: chain.length ? chain : wanted, available: ids.length };
  } catch (err) {
    if (err instanceof GeminiError) throw new AiError(err.kind, err.message, err.status);
    if (err instanceof AiError) throw err;
    throw new AiError("unknown", String(err));
  }
}

/** Hebrew, user-facing message for each failure kind, naming the provider. */
export function userFacingError(kind: AiErrorKind, provider: Provider): string {
  const { name, company, keySite } = PROVIDERS[provider];
  switch (kind) {
    case "missing_key":
      return `לא נשמר מפתח API של ${name}. פתחו את ההגדרות (⚙️) והדביקו מפתח, או בחרו ספק אחר.`;
    case "invalid_key":
      return `מפתח ה-API של ${name} אינו תקין או שאין לו הרשאה. בדקו אותו בהגדרות (⚙️).`;
    case "overloaded":
      return `השרתים של ${company} עמוסים כרגע או שהחיבור נכשל. ניסינו כמה פעמים וגם מודלים חלופיים — נסו שוב בעוד דקה.`;
    case "rate_limited":
      return "נשלחו יותר מדי בקשות בזמן קצר. המתינו כדקה ונסו שוב.";
    case "quota_exceeded":
      return provider === "gemini"
        ? "המכסה של מפתח Gemini נוצלה. נסו שוב מחר, או הפעילו חיוב ב-Google AI Studio."
        : `נגמרה היתרה (קרדיט) בחשבון ה-API של ${name}. יש להוסיף קרדיט ב-${keySite} — מנוי לצ׳אט אינו כולל שימוש ב-API.`;
    case "model_not_found":
      return `אף אחד מהמודלים של ${name} אינו זמין למפתח הזה. נקו את שדה המודל בהגדרות (⚙️) או נסו שוב מאוחר יותר.`;
    case "bad_request":
      return "הבקשה נדחתה (ייתכן שהתמונה גדולה מדי או לא נתמכת). נסו תמונה אחרת או הדביקו טקסט.";
    case "blocked":
      return "המודל לא החזיר תשובה עבור הקלט הזה. נסו תמונה ברורה יותר או הדביקו את הטקסט.";
    default:
      return `אירעה שגיאה לא צפויה מול ${name}. נסו שוב.`;
  }
}
