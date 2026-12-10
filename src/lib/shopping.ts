// Explicit .ts extensions so `node --test` can import this file directly.
import { formatAmount, normalizeAmount, parseAmount } from "./amounts.ts";
import type { Recipe, ShoppingItem } from "./types.ts";

export { formatAmount, parseAmount };

/** Maps unit spellings (Hebrew & English, singular/plural/abbreviated) to one canonical label. */
const UNIT_ALIASES: Record<string, string> = {};
const UNIT_GROUPS: [string, string[]][] = [
  ["כוס", ["כוס", "כוסות", "cup", "cups", "c"]],
  ["כף", ["כף", "כפות", "tbsp", "tablespoon", "tablespoons", "T"]],
  ["כפית", ["כפית", "כפיות", "tsp", "teaspoon", "teaspoons", "t"]],
  ["גרם", ["גרם", "גר", "גר'", "ג'", "g", "gr", "gram", "grams"]],
  ['ק"ג', ['ק"ג', "קג", "קילו", "kg", "kilo", "kilogram", "kilograms"]],
  ['מ"ל', ['מ"ל', "מל", "ml", "milliliter", "milliliters"]],
  ["ליטר", ["ליטר", "ליטרים", "l", "liter", "liters", "litre"]],
  ["יחידה", ["יחידה", "יחידות", "יח'", "pcs", "piece", "pieces", "unit", "units"]],
  ["שן", ["שן", "שיני", "שיניים", "clove", "cloves"]],
  ["חבילה", ["חבילה", "חבילות", "package", "packages", "pack"]],
  ["קופסה", ["קופסה", "קופסת", "קופסאות", "can", "cans"]],
  ["צרור", ["צרור", "צרורות", "bunch"]],
  ["קורט", ["קורט", "pinch"]],
];
for (const [canon, aliases] of UNIT_GROUPS) {
  for (const a of aliases) UNIT_ALIASES[a.toLowerCase()] = canon;
}

export function normalizeUnit(unit: string): string {
  const u = unit.trim().replace(/[״“”]/g, '"').replace(/[׳‘’]/g, "'");
  if (!u) return "";
  // Case-sensitive check first so "T" (tbsp) and "t" (tsp) stay distinct.
  for (const [canon, aliases] of UNIT_GROUPS) if (aliases.includes(u)) return canon;
  return UNIT_ALIASES[u.toLowerCase()] ?? u.replace(/\.$/, "");
}

/** True for unit words we recognise ("כוס", "כפות", "גרם", "cups"…). */
export function isKnownUnit(word: string): boolean {
  const w = word.trim();
  if (!w) return false;
  return UNIT_GROUPS.some(([canon, aliases]) => canon === w || aliases.includes(w) || aliases.includes(w.toLowerCase()));
}

/**
 * Normalizes one ingredient: Hebrew number words → digits, empty amount → "1",
 * and a unit that ended up inside the amount is moved out:
 *   { amount: "כוס וחצי", unit: "" }  → { amount: "1 1/2", unit: "כוס" }
 *   { amount: "שתי כוסות", unit: "" } → { amount: "2", unit: "כוס" }
 *   { amount: "כף", unit: "" }        → { amount: "1", unit: "כף" }
 */
export function normalizeIngredient<T extends { amount: string; unit: string }>(ing: T): T {
  let amount = (ing.amount ?? "").trim();
  let unit = (ing.unit ?? "").trim();
  if (!unit && amount) {
    const words = amount.split(/\s+/);
    if (words.length === 1 && isKnownUnit(words[0]) && parseAmount(words[0]) == null) {
      // "כף" → 1 כף
      unit = words[0];
      amount = "1";
    } else if (words.length >= 2 && isKnownUnit(words[0]) && /^ו/.test(words[1])) {
      // "כוס וחצי" / "כוס ורבע" → "1 וחצי" + כוס
      unit = words[0];
      amount = `1 ${words.slice(1).join(" ")}`;
    } else if (words.length >= 2 && isKnownUnit(words[words.length - 1])) {
      // "שתי כוסות" / "2 כפות" / "חצי כוס"
      const head = words.slice(0, -1).join(" ");
      if (parseAmount(head) != null) {
        unit = words[words.length - 1];
        amount = head;
      }
    }
  }
  return { ...ing, amount: normalizeAmount(amount), unit };
}

/** Normalizes an ingredient name for matching: case, punctuation, whitespace, Hebrew niqqud. */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, "") // niqqud & cantillation
    .replace(/\([^)]*\)/g, "") // drop parenthetical notes: "בצל (קצוץ)"
    .replace(/[.,;:!?"'״׳*]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function itemKey(name: string, unit: string): string {
  return `${normalizeName(name)}|${normalizeUnit(unit)}`;
}

interface Bucket {
  name: string;
  unit: string;
  numeric: number;
  hasNumeric: boolean;
  texts: string[];
  sources: Set<string>;
  checked: boolean;
  manual: boolean;
}

function addAmount(b: Bucket, amount: string) {
  // A merged amount may already look like "2½ + קורט": add each part separately.
  for (const part of normalizeAmount(amount).split(" + ")) {
    const n = parseAmount(part);
    if (n != null) {
      b.numeric += n;
      b.hasNumeric = true;
    } else if (part.trim() && !b.texts.includes(part.trim())) {
      b.texts.push(part.trim());
    }
  }
}

function bucketAmount(b: Bucket): string {
  return [...(b.hasNumeric ? [formatAmount(b.numeric)] : []), ...b.texts].join(" + ");
}

/** One row per distinct ingredient (normalized name + unit) across the given recipes. */
export function aggregateIngredients(recipes: Recipe[]): ShoppingItem[] {
  const items = recipes.flatMap((r) =>
    r.ingredients
      .filter((i) => i.name.trim())
      .map((i) => normalizeIngredient(i))
      .map<ShoppingItem>((i) => ({
        key: itemKey(i.name, i.unit),
        name: i.name.trim(),
        amount: i.amount,
        unit: normalizeUnit(i.unit),
        checked: false,
        sources: [r.title],
      })),
  );
  return mergeItems([], items);
}

/**
 * Merges `incoming` into `existing`. Items with the same key have their amounts
 * summed (numeric parts added, text parts like "קורט" kept once) and sources joined.
 * An existing item that was already checked ("in the cart") is un-checked when more
 * of it is added, so the extra quantity isn't missed.
 */
export function mergeItems(existing: ShoppingItem[], incoming: ShoppingItem[]): ShoppingItem[] {
  const buckets = new Map<string, Bucket>();
  const order: string[] = [];
  const put = (item: ShoppingItem, isIncoming: boolean) => {
    const key = itemKey(item.name, item.unit);
    let b = buckets.get(key);
    if (!b) {
      b = {
        name: item.name,
        unit: normalizeUnit(item.unit),
        numeric: 0,
        hasNumeric: false,
        texts: [],
        sources: new Set(),
        checked: item.checked,
        manual: Boolean(item.manual),
      };
      buckets.set(key, b);
      order.push(key);
    } else if (isIncoming) {
      b.checked = false;
    }
    addAmount(b, item.amount);
    item.sources.forEach((s) => b.sources.add(s));
    if (!item.manual) b.manual = false;
  };
  existing.forEach((i) => put(i, false));
  incoming.forEach((i) => put(i, true));

  return order.map((key) => {
    const b = buckets.get(key)!;
    return {
      key,
      name: b.name,
      amount: bucketAmount(b),
      unit: b.unit,
      checked: b.checked,
      sources: [...b.sources],
      ...(b.manual ? { manual: true } : {}),
    };
  });
}

/* ------------------------------------------------ partial "have at home" */

/** Splits "2½ + קורט" into its numeric total (2.5) and text parts (["קורט"]). */
export function splitAmount(amount: string): { numeric: number | null; texts: string[] } {
  let numeric: number | null = null;
  const texts: string[] = [];
  for (const part of normalizeAmount(amount).split(" + ")) {
    const n = parseAmount(part);
    if (n != null) numeric = (numeric ?? 0) + n;
    else if (part.trim()) texts.push(part.trim());
  }
  return { numeric, texts };
}

/** True when the amount has a number we can subtract from ("2 ליטר": yes, "לפי הטעם": no). */
export function hasNumericAmount(amount: string): boolean {
  return splitAmount(amount).numeric != null;
}

export type HaveResult =
  | {
      ok: true;
      /** Quantity the user has, in the item's unit. */
      have: number;
      /** What's left to buy ("" when fully covered). */
      remaining: string;
      /** True when nothing is left to buy. */
      covered: boolean;
    }
  | { ok: false; error: string };

/** Avoids float noise such as 1.4999999 before formatting. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Subtracts a "have at home" quantity typed by the user from an item's amount.
 * Accepts digits, fractions and Hebrew words ("חצי", "1/2", "0.5", "2 1/2", "שניים וחצי"),
 * optionally with a unit ("חצי ליטר"), which must match the item's unit.
 *   subtractHave({ amount: "2", unit: "ליטר" }, "חצי") → { remaining: "1½", covered: false }
 */
export function subtractHave(item: { amount: string; unit: string }, input: string): HaveResult {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "הקלידו כמה יש לכם, למשל: חצי, 1/2, 0.5" };

  const { numeric, texts } = splitAmount(item.amount);
  if (numeric == null) return { ok: false, error: "לפריט הזה אין כמות מספרית — סמנו \"יש לי הכל\" במקום." };

  // Let the user type a unit ("חצי ליטר"); it has to match the item's unit.
  const typed = normalizeIngredient({ amount: raw, unit: "" });
  if (typed.unit && normalizeUnit(typed.unit) !== normalizeUnit(item.unit)) {
    return {
      ok: false,
      error: item.unit
        ? `היחידה לא תואמת — הקלידו כמות ב${normalizeUnit(item.unit)}.`
        : "לפריט הזה אין יחידה — הקלידו מספר בלבד.",
    };
  }
  const have = parseAmount(typed.amount);
  if (have == null || !Number.isFinite(have)) {
    return { ok: false, error: "לא הצלחנו להבין את הכמות. נסו: חצי, 1/2, 0.5, 2 1/2" };
  }
  if (have < 0) return { ok: false, error: "הכמות לא יכולה להיות שלילית." };

  const left = clean(numeric - have);
  // Text parts like "קורט" can't be subtracted; they stay on the list when the number is covered.
  const parts = [...(left > 0 ? [formatAmount(left)] : []), ...texts];
  return { ok: true, have: clean(have), remaining: parts.join(" + "), covered: parts.length === 0 };
}

/**
 * Applies a partial "have at home" amount to a list item.
 * Returns the updated item, or null when nothing is left to buy.
 */
export function applyHaveToItem<T extends ShoppingItem>(item: T, input: string): { item: T | null; result: HaveResult } {
  const result = subtractHave(item, input);
  if (!result.ok) return { item, result };
  return { item: result.covered ? null : { ...item, amount: result.remaining }, result };
}
