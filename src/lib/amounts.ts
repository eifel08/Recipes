/**
 * Ingredient amount normalization:
 *  - empty / missing amount → "1"
 *  - Hebrew number words → digits / fractions ("חצי" → "1/2", "שניים וחצי" → "2 1/2")
 *  - parse / format helpers shared by display and shopping-list math.
 */

const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};

/** Whole-number words (masculine, feminine and construct forms). */
const NUMBER_WORDS: Record<string, number> = {
  אחד: 1, אחת: 1,
  שניים: 2, שנים: 2, שני: 2, שתיים: 2, שתים: 2, שתי: 2, זוג: 2,
  שלושה: 3, שלשה: 3, שלוש: 3, שלש: 3, שלושת: 3,
  ארבעה: 4, ארבע: 4, ארבעת: 4,
  חמישה: 5, חמשה: 5, חמש: 5, חמשת: 5,
  שישה: 6, ששה: 6, שש: 6, ששת: 6,
  שבעה: 7, שבע: 7, שבעת: 7,
  שמונה: 8, שמונת: 8,
  תשעה: 9, תשע: 9, תשעת: 9,
  עשרה: 10, עשר: 10, עשרת: 10,
  תריסר: 12,
};

/** Fraction phrases, longest first so "שלושה רבעים" wins over "רבעים". */
const FRACTION_PHRASES: [string, [number, number]][] = [
  ["שלושה רבעים", [3, 4]], ["שלושת רבעי", [3, 4]], ["שלושת רבעים", [3, 4]], ["שלוש רבעים", [3, 4]],
  ["שני שלישים", [2, 3]], ["שני שליש", [2, 3]], ["שתי שליש", [2, 3]], ["שתי שלישים", [2, 3]],
  ["חצי", [1, 2]], ["מחצית", [1, 2]],
  ["רבע", [1, 4]],
  ["שליש", [1, 3]],
  ["שמינית", [1, 8]],
];

function fractionString(whole: number, num: number, den: number): string {
  if (!num) return String(whole);
  return whole ? `${whole} ${num}/${den}` : `${num}/${den}`;
}

/** Converts a fraction phrase ("חצי", "שלושה רבעים") to [num, den], or null. */
function matchFraction(s: string): [number, number] | null {
  const t = s.trim();
  for (const [phrase, frac] of FRACTION_PHRASES) if (t === phrase) return frac;
  return null;
}

/** "שתיים", "2", "2.5" → number; null otherwise. */
function matchWhole(s: string): number | null {
  const t = s.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t);
  return NUMBER_WORDS[t] ?? null;
}

/**
 * Converts Hebrew number words to a numeric/fraction string. Leaves anything it
 * doesn't understand ("קורט", "לפי הטעם", "2-3") untouched. Empty → "1".
 */
export function normalizeAmount(raw: string | null | undefined): string {
  const s = (raw ?? "").replace(/[\u0591-\u05C7]/g, "").replace(/\s+/g, " ").trim();
  if (!s) return "1";

  // "1 ½" / "1½" → "1 1/2"
  const uni = s.match(/^(\d+)?\s*([½⅓⅔¼¾⅛⅜⅝⅞])$/);
  if (uni) {
    const v = UNICODE_FRACTIONS[uni[2]];
    const [n, d] = toFraction(v);
    return fractionString(uni[1] ? parseInt(uni[1], 10) : 0, n, d);
  }

  const whole = matchWhole(s);
  if (whole != null) return String(whole);

  const frac = matchFraction(s);
  if (frac) return fractionString(0, ...frac);

  // "<whole> ו<fraction>": "שניים וחצי", "2 וחצי", "אחת ורבע", "1 ושלושה רבעים"
  const m = s.match(/^(.+?)\s+ו-?\s*(.+)$/);
  if (m) {
    const w = matchWhole(m[1]);
    const f = matchFraction(m[2]);
    if (w != null && Number.isInteger(w) && f) return fractionString(w, ...f);
  }

  return s;
}

function toFraction(v: number): [number, number] {
  for (const den of [2, 3, 4, 8]) {
    const num = Math.round(v * den);
    if (Math.abs(num / den - v) < 1e-6) return [num, den];
  }
  return [Math.round(v * 100), 100];
}

/** Parses "2", "1.5", "1/2", "1 1/2", "1½", "½" and Hebrew words. Returns null for ranges/text. */
export function parseAmount(raw: string): number | null {
  let s = normalizeAmount(raw).replace(",", ".");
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
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s) + extra;
  return null;
}

/** Formats a number nicely: 1.5 → "1½", 0.333 → "⅓", 2 → "2". */
export function formatAmount(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  if (frac < 0.02) return String(whole);
  for (const [sym, val] of Object.entries(UNICODE_FRACTIONS)) {
    if (Math.abs(frac - val) < 0.02) return whole ? `${whole}${sym}` : sym;
  }
  if (1 - frac < 0.02) return String(whole + 1);
  return String(Math.round(n * 100) / 100);
}

/** What the UI shows for an amount: numeric values pretty-printed, text kept. */
export function displayAmount(raw: string): string {
  const n = parseAmount(raw);
  return n == null ? normalizeAmount(raw) : formatAmount(n);
}
