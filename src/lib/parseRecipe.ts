"use client";

import { AiError, activeCredentials, generateStructured, PROVIDERS, supportedImageTypes, userFacingError } from "./ai";
import type { AiSettings } from "./settings";
import { normalizeIngredient } from "./shopping";
import type { ParsedRecipe } from "./types";

const MAX_IMAGES = 4;
const MAX_TEXT_CHARS = 40_000;
const MAX_IMAGE_BASE64_CHARS = 8_000_000; // ~6 MB per image after base64

const RECIPE_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Recipe title." },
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
          instruction: {
            type: "string",
            description: 'Step text. Keep any time in the text as number + unit, e.g. "לאפות 25 דקות".',
          },
        },
        required: ["stepNumber", "instruction"],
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
- Keep every time mentioned in a step INSIDE the step text, as a number + unit word, e.g. "לאפות 25 דקות", "לתת לנוח חצי שעה", "לבשל שעה וחצי", "לערבב 30 שניות". The app detects timers from the step text, so never drop, round or move a time out of the text. Do not invent times that are not in the recipe.
- If the input contains no recipe, return an empty title and empty arrays.`;

const WEB_PAGE_INSTRUCTION = `You extract a cooking recipe from the text of a web page and return it in HEBREW.
The text may include navigation, ads, stories, comments and links to other recipes: ignore all of that and extract only the page's main recipe.
Rules:
- Write the title, ingredient names, units and steps in natural Hebrew. If the recipe is not in Hebrew, translate it (keep brand names as is).
- Units: use Hebrew units ("כוס", "כף", "כפית", "גרם", "מ״ל", "ק״ג", "יחידה"). Keep imperial amounts as given but translate the unit ("oz" → "אונקיה", "lb" → "ליברה"); convert °F to °C in the step text.
- Never invent ingredients or steps that are not on the page.
- Split each ingredient into name, amount and unit. Use "" for a missing unit.
- amount: digits and fractions ("1/2", "1 1/2", "2-3"). If no amount is given, use "1". Keep non-numeric amounts like "קורט" or "לפי הטעם".
- Split the method into short, ordered steps numbered from 1. If the page groups ingredients or steps into parts (e.g. dough / filling), keep that by prefixing the ingredient name or step with the part name.
- Keep every time mentioned in a step INSIDE the step text, in Hebrew words with digits, e.g. "לאפות 25 דקות", "לתת לנוח חצי שעה", "לבשל שעה וחצי". The app detects timers from the step text. Do not invent times.
- If the page contains no recipe, return an empty title and empty arrays.`;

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
      .map((s: Record<string, unknown>) => ({ instruction: String(s?.instruction ?? "").trim() }))
      .filter((s) => s.instruction)
      .map((s, idx) => ({ stepNumber: idx + 1, ...s })),
  };
}

export type ParseInput = {
  text?: string;
  images?: { data: string; mimeType: string }[];
  /** Set when `text` is the content of this web page (URL import). */
  pageUrl?: string;
};

/** Parses a recipe with the active AI provider, in the browser. Throws Error with a Hebrew message. */
export async function parseRecipe(settings: AiSettings, input: ParseInput): Promise<ParsedRecipe> {
  const text = input.text?.trim() ?? "";
  const images = input.images ?? [];
  const { provider } = activeCredentials(settings);
  const providerName = PROVIDERS[provider].name;

  if (!text && images.length === 0) throw new Error("יש לצרף תמונה או טקסט.");
  if (text.length > MAX_TEXT_CHARS) throw new Error("הטקסט ארוך מדי.");
  if (images.length > MAX_IMAGES) throw new Error(`ניתן לצרף עד ${MAX_IMAGES} תמונות.`);
  const allowed = supportedImageTypes(provider);
  for (const img of images) {
    if (!allowed.has(img.mimeType)) {
      throw new Error(
        /hei[cf]/.test(img.mimeType)
          ? `${providerName} לא תומך בתמונות HEIC. צלמו צילום מסך של התמונה, או שנו בהגדרות המצלמה ל-JPEG („הכי תואם”).`
          : "פורמט תמונה לא נתמך.",
      );
    }
    if (img.data.length > MAX_IMAGE_BASE64_CHARS) throw new Error("התמונה גדולה מדי.");
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("אין חיבור לאינטרנט. זיהוי מתכונים דורש חיבור — אפשר להמשיך לגלוש במתכונים השמורים.");
  }

  const prompt = input.pageUrl
    ? `Extract the main recipe from this web page (${input.pageUrl}) and return it in Hebrew:\n\n${text}`
    : text
      ? `Extract the recipe from the following ${images.length ? "images and " : ""}text:\n\n${text}`
      : "Extract the recipe from the attached image(s).";

  let raw: unknown;
  try {
    ({ data: raw } = await generateStructured(settings, {
      system: input.pageUrl ? WEB_PAGE_INSTRUCTION : SYSTEM_INSTRUCTION,
      schema: RECIPE_SCHEMA,
      schemaName: "save_recipe",
      text: prompt,
      images,
      temperature: 0.2,
    }));
  } catch (err) {
    if (err instanceof AiError) {
      console.error(
        `[parse-recipe] ${providerName} failed [${err.kind}]${err.status ? ` status=${err.status}` : ""}${
          err.model ? ` lastModel=${err.model}` : ""
        }\n  cause: ${err.message}${err.attempts.length ? `\n  attempts: ${err.attempts.join(" | ")}` : ""}`,
      );
      throw new Error(userFacingError(err.kind, provider));
    }
    console.error(`[parse-recipe] unexpected error calling ${providerName}`, err);
    throw new Error(userFacingError("unknown", provider));
  }

  const recipe = normalize(raw);
  if (!recipe.title && recipe.ingredients.length === 0 && recipe.steps.length === 0) {
    throw new Error(
      input.pageUrl
        ? "לא נמצא מתכון בדף. אפשר להעתיק את טקסט המתכון ולהדביק בלשונית „טקסט”, או לצלם מסך ולהעלות בלשונית „תמונה”."
        : "לא זוהה מתכון בקלט. ודאו שהתמונה ברורה ומכילה מתכון.",
    );
  }
  return recipe;
}
