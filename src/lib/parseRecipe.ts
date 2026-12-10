"use client";

import type { Part } from "@google/genai";
import { normalizeIngredient } from "./shopping";
import { GeminiError, generateWithFallback, userFacingError, type GeminiSettings } from "./gemini";
import type { ParsedRecipe } from "./types";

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
            description: 'Quantity in digits/fractions, e.g. "2", "1/2", "1 1/2", "2-3". "1" if none is given.',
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
- Split each ingredient into name, amount and unit. Use "" for a missing unit.
- amount: write numbers as digits and fractions, converting Hebrew number words ("חצי" → "1/2", "שתי" → "2", "כוס וחצי" → amount "1 1/2", unit "כוס"). If no amount is given, use "1". Keep non-numeric amounts like "קורט" or "לפי הטעם" as written.
- Split the method into short, ordered steps numbered from 1.
- durationInMinutes: if a step mentions a specific waiting, cooking, baking, resting, rising or chilling time, convert it to whole minutes ("שעה" = 60, "חצי שעה" = 30, "שעה וחצי" = 90, "רבע שעה" = 15, "overnight" = 480). For a range ("20-25 דקות") use the upper bound. Otherwise null.
- If the input contains no recipe, return an empty title and empty arrays.`;

function normalize(raw: unknown): ParsedRecipe {
  const r = (raw ?? {}) as Record<string, unknown>;
  const ingredients = Array.isArray(r.ingredients) ? r.ingredients : [];
  const steps = Array.isArray(r.steps) ? r.steps : [];
  return {
    title: String(r.title ?? "").trim(),
    ingredients: ingredients
      .map((i: Record<string, unknown>) =>
        normalizeIngredient({
          name: String(i?.name ?? "").trim(),
          amount: i?.amount == null ? "" : String(i.amount),
          unit: String(i?.unit ?? "").trim(),
        }),
      )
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

export type ParseInput = { text?: string; images?: { data: string; mimeType: string }[] };

/** Parses a recipe from text and/or images, in the browser. Throws Error with a Hebrew message. */
export async function parseRecipe(settings: GeminiSettings, input: ParseInput): Promise<ParsedRecipe> {
  const text = input.text?.trim() ?? "";
  const images = input.images ?? [];

  if (!text && images.length === 0) throw new Error("יש לצרף תמונה או טקסט.");
  if (text.length > MAX_TEXT_CHARS) throw new Error("הטקסט ארוך מדי.");
  if (images.length > MAX_IMAGES) throw new Error(`ניתן לצרף עד ${MAX_IMAGES} תמונות.`);
  for (const img of images) {
    if (!ALLOWED_MIME.has(img.mimeType)) throw new Error("פורמט תמונה לא נתמך.");
    if (img.data.length > MAX_IMAGE_BASE64_CHARS) throw new Error("התמונה גדולה מדי.");
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("אין חיבור לאינטרנט. זיהוי מתכונים דורש חיבור — אפשר להמשיך לגלוש במתכונים השמורים.");
  }

  const parts: Part[] = images.map((img) => ({ inlineData: { data: img.data, mimeType: img.mimeType } }));
  parts.push({
    text: text
      ? `Extract the recipe from the following ${images.length ? "images and " : ""}text:\n\n${text}`
      : "Extract the recipe from the attached image(s).",
  });

  let raw: string;
  try {
    ({ text: raw } = await generateWithFallback(settings, {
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
      throw new Error(userFacingError(err.kind));
    }
    console.error("[parse-recipe] unexpected error calling Gemini", err);
    throw new Error(userFacingError("unknown"));
  }

  let recipe: ParsedRecipe;
  try {
    recipe = normalize(JSON.parse(raw));
  } catch (err) {
    console.error("[parse-recipe] model returned invalid JSON", err, raw.slice(0, 500));
    throw new Error("תשובת המודל לא הייתה JSON תקין. נסו שוב.");
  }
  if (!recipe.title && recipe.ingredients.length === 0 && recipe.steps.length === 0) {
    throw new Error("לא זוהה מתכון בקלט. ודאו שהתמונה ברורה ומכילה מתכון.");
  }
  return recipe;
}
