import type { Recipe, ShoppingItem, ShoppingList } from "./types";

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

/** Normalizes an ingredient name for matching: case, punctuation, whitespace, Hebrew niqqud. */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "") // niqqud & cantillation
    .replace(/\([^)]*\)/g, "") // drop parenthetical notes: "בצל (קצוץ)"
    .replace(/[.,;:!?"'״׳*]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 0.5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 0.25, "¾": 0.75, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
};

/** Parses "2", "1.5", "1/2", "1 1/2", "1½", "½". Returns null for ranges or words. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(",", ".");
  if (!s) return null;
  let extra = 0;
  const last = s.slice(-1);
  if (last in UNICODE_FRACTIONS) {
    extra = UNICODE_FRACTIONS[last];
    s = s.slice(0, -1).trim();
    if (!s) return extra;
  }
  let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return +m[1] + +m[2] / +m[3] + extra;
  m = s.match(/^(\d+)\/(\d+)$/);
  if (m) return +m[1] / +m[2] + extra;
  m = s.match(/^\d+(\.\d+)?$/);
  if (m) return parseFloat(s) + extra;
  return null;
}

/** Formats a number nicely: 1.5 → "1½", 0.333 → "⅓", 2 → "2". */
export function formatAmount(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  for (const [sym, val] of Object.entries(UNICODE_FRACTIONS)) {
    if (Math.abs(frac - val) < 0.02) return whole ? `${whole}${sym}` : sym;
  }
  if (frac < 0.02) return String(whole);
  return String(Math.round(n * 100) / 100);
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
}

/**
 * Combines ingredients from several recipes. Ingredients with the same normalized
 * name and unit are merged: numeric amounts are summed, anything non-numeric
 * ("קורט", "2-3", "לפי הטעם") is kept and joined with " + ".
 * Checked state of items already in `previous` is preserved, and manual items are kept.
 */
export function buildShoppingList(recipes: Recipe[], previous?: ShoppingList): ShoppingList {
  const buckets = new Map<string, Bucket>();

  for (const recipe of recipes) {
    for (const ing of recipe.ingredients) {
      if (!ing.name.trim()) continue;
      const unit = normalizeUnit(ing.unit);
      const key = itemKey(ing.name, ing.unit);
      let b = buckets.get(key);
      if (!b) {
        b = { name: ing.name.trim(), unit, numeric: 0, hasNumeric: false, texts: [], sources: new Set() };
        buckets.set(key, b);
      }
      b.sources.add(recipe.title);
      const n = parseAmount(ing.amount);
      if (n != null) {
        b.numeric += n;
        b.hasNumeric = true;
      } else if (ing.amount.trim()) {
        b.texts.push(ing.amount.trim());
      }
    }
  }

  const prevChecked = new Map(previous?.items.map((i) => [i.key, i.checked]) ?? []);
  const items: ShoppingItem[] = [...buckets.entries()].map(([key, b]) => {
    const parts = [...(b.hasNumeric ? [formatAmount(b.numeric)] : []), ...b.texts];
    return {
      key,
      name: b.name,
      amount: parts.join(" + "),
      unit: b.unit,
      checked: prevChecked.get(key) ?? false,
      sources: [...b.sources],
    };
  });

  const manual = previous?.items.filter((i) => i.manual && !buckets.has(i.key)) ?? [];
  items.sort((a, b) => a.name.localeCompare(b.name, "he"));

  return {
    recipeIds: recipes.map((r) => r.id),
    items: [...items, ...manual],
    updatedAt: Date.now(),
  };
}
