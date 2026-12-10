import type { Part } from "@google/genai";
import { GeminiError, generateWithFallback, userFacingError } from "@/lib/gemini";
import type { ParseRecipeRequest, ParseRecipeResponse, ParsedRecipe } from "@/lib/types";

const MAX_IMAGES = 4;
const MAX_TEXT_CHARS = 30_000;
const MAX_IMAGE_BASE64_CHARS = 8_000_000; // ~6 MB per image after base64
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

const RECIPE_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Recipe title, in the recipe's original language." },
    ingredients: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Ingredient name only, without the quantity." },
          amount: {
            type: "string",
            description: 'Quantity as written, e.g. "2", "1/2", "1 1/2", "2-3". Empty string if none.',
          },
          unit: {
            type: "string",
            description: 'Unit of measure, e.g. "כוס", "כף", "גרם". Empty string if none.',
          },
        },
        required: ["name", "amount", "unit"],
      },
    },
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          stepNumber: { type: "integer" },
          instruction: { type: "string" },
          durationInMinutes: {
            type: ["integer", "null"],
            description:
              "Minutes of waiting/cooking/baking/resting/chilling explicitly mentioned in this step, else null.",
          },
        },
        required: ["stepNumber", "instruction", "durationInMinutes"],
      },
    },
  },
  required: ["title", "ingredients", "steps"],
};

const SYSTEM_INSTRUCTION = `You extract cooking recipes from photos (handwritten notes, cookbook pages) or raw text.
Rules:
- Keep all text in the recipe's ORIGINAL language (usually Hebrew). Do not translate.
- Fix obvious OCR mistakes, but never invent ingredients or steps that are not there.
- Split each ingredient into name, amount and unit. Use "" for a missing amount or unit.
- Split the method into short, ordered steps numbered from 1.
- durationInMinutes: if a step mentions a specific waiting, cooking, baking, resting, rising or chilling time, convert it to whole minutes ("שעה" = 60, "חצי שעה" = 30, "שעה וחצי" = 90, "רבע שעה" = 15, "overnight" = 480). For a range ("20-25 דקות") use the upper bound. Otherwise null.
- If the input contains no recipe, return an empty title and empty arrays.`;

function json(body: ParseRecipeResponse, status = 200) {
  return Response.json(body, { status });
}

function normalize(raw: unknown): ParsedRecipe {
  const r = (raw ?? {}) as Record<string, unknown>;
  const ingredients = Array.isArray(r.ingredients) ? r.ingredients : [];
  const steps = Array.isArray(r.steps) ? r.steps : [];
  return {
    title: String(r.title ?? "").trim(),
    ingredients: ingredients
      .map((i: Record<string, unknown>) => ({
        name: String(i?.name ?? "").trim(),
        amount: i?.amount == null ? "" : String(i.amount).trim(),
        unit: String(i?.unit ?? "").trim(),
      }))
      .filter((i) => i.name),
    steps: steps
      .map((s: Record<string, unknown>) => {
        const d = Number(s?.durationInMinutes);
        return {
          instruction: String(s?.instruction ?? "").trim(),
          durationInMinutes: s?.durationInMinutes != null && Number.isFinite(d) && d > 0 ? Math.round(d) : null,
        };
      })
      .filter((s) => s.instruction)
      .map((s, idx) => ({ stepNumber: idx + 1, ...s })),
  };
}

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.error("[parse-recipe] GEMINI_API_KEY is not set");
    const { message, status } = userFacingError("missing_key");
    return json({ ok: false, error: message }, status);
  }

  let body: ParseRecipeRequest;
  try {
    body = (await request.json()) as ParseRecipeRequest;
  } catch {
    return json({ ok: false, error: "בקשה לא תקינה." }, 400);
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  const images = Array.isArray(body.images) ? body.images : [];

  if (!text && images.length === 0) return json({ ok: false, error: "יש לצרף תמונה או טקסט." }, 400);
  if (text.length > MAX_TEXT_CHARS) return json({ ok: false, error: "הטקסט ארוך מדי." }, 413);
  if (images.length > MAX_IMAGES) return json({ ok: false, error: `ניתן לצרף עד ${MAX_IMAGES} תמונות.` }, 400);
  for (const img of images) {
    if (!img || typeof img.data !== "string" || !ALLOWED_MIME.has(img.mimeType)) {
      return json({ ok: false, error: "פורמט תמונה לא נתמך." }, 400);
    }
    if (img.data.length > MAX_IMAGE_BASE64_CHARS) return json({ ok: false, error: "התמונה גדולה מדי." }, 413);
  }

  const parts: Part[] = images.map((img) => ({ inlineData: { data: img.data, mimeType: img.mimeType } }));
  parts.push({
    text: text
      ? `Extract the recipe from the following ${images.length ? "images and " : ""}text:\n\n${text}`
      : "Extract the recipe from the attached image(s).",
  });

  let raw: string;
  try {
    ({ text: raw } = await generateWithFallback({
      contents: [{ role: "user", parts }],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: "application/json",
        responseJsonSchema: RECIPE_SCHEMA,
        temperature: 0.2,
      },
    }));
  } catch (err) {
    if (err instanceof GeminiError) {
      console.error(
        `[parse-recipe] Gemini failed [${err.kind}]${err.status ? ` status=${err.status}` : ""}${
          err.model ? ` lastModel=${err.model}` : ""
        }\n  cause: ${err.message}${err.attempts.length ? `\n  attempts: ${err.attempts.join(" | ")}` : ""}`,
      );
      const { message, status } = userFacingError(err.kind);
      const headers = status === 503 || status === 429 ? { "Retry-After": "60" } : undefined;
      return Response.json({ ok: false, error: message } satisfies ParseRecipeResponse, { status, headers });
    }
    console.error("[parse-recipe] unexpected error calling Gemini", err);
    const { message, status } = userFacingError("unknown");
    return json({ ok: false, error: message }, status);
  }

  let recipe: ParsedRecipe;
  try {
    recipe = normalize(JSON.parse(raw));
  } catch (err) {
    console.error("[parse-recipe] model returned invalid JSON", err, raw.slice(0, 500));
    return json({ ok: false, error: "תשובת המודל לא הייתה JSON תקין. נסו שוב." }, 502);
  }
  if (!recipe.title && recipe.ingredients.length === 0 && recipe.steps.length === 0) {
    return json({ ok: false, error: "לא זוהה מתכון בקלט. ודאו שהתמונה ברורה ומכילה מתכון." }, 422);
  }
  return json({ ok: true, recipe });
}
