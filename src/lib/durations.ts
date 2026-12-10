/**
 * Detects waiting / cooking / resting durations in (mostly Hebrew) step text.
 *
 *   detectDurations("לבשל 10 דקות ואז לתת לנוח עוד 5 דקות")
 *     → [{ seconds: 600, … }, { seconds: 300, … }]
 *
 * Supported:
 *  - digits, decimals, fractions: "25 דקות", "1.5 שעות", "1/2 שעה", "½ שעה", "1 1/2 שעות"
 *  - Hebrew number words, incl. teens and tens: "שתי דקות", "חמש עשרה דקות", "עשרים וחמש דקות"
 *  - implicit one: "דקה", "שעה", "דקה אחת", "במשך דקה", "לשעה"
 *  - fraction words: "חצי דקה", "רבע שעה", "שלושת רבעי שעה"
 *  - "…וחצי / ורבע": "שעה וחצי", "3 דקות וחצי", "שתיים וחצי דקות", "שעתיים"
 *  - compound: "שעה ו-20 דקות", "דקה ו-30 שניות"
 *  - ranges: "20-25 דקות", "20 עד 25 דקות", "בין 20 ל-25 דקות" (timer uses the lower bound,
 *    so you check early; `maxSeconds` keeps the upper bound)
 *  - attached prefixes: "כ-25 דקות", "כעשר דקות", "לחצי שעה", "כשעתיים"
 *  - overnight: "למשך הלילה", "כל הלילה", "לילה שלם" (8 hours)
 *
 * Self-contained (no imports) so it can be unit-tested with `node --test`.
 */

export interface DetectedDuration {
  /** Duration to use for a timer, in seconds (lower bound for ranges). */
  seconds: number;
  /** Upper bound for ranges ("20-25 דקות" → 1500); equals `seconds` otherwise. */
  maxSeconds: number;
  /** The matched text as written in the step (without a leading prefix letter). */
  text: string;
  /** Position of `text` in the original string. */
  index: number;
  /** Short Hebrew label for buttons, e.g. "25 דק׳", "1½ שעות", "20-25 דק׳". */
  label: string;
}

/* ---------------------------------------------------------------- numbers */

const UNITS: Record<string, number> = {
  אחת: 1, אחד: 1,
  שתיים: 2, שתים: 2, שתי: 2, שניים: 2, שנים: 2, שני: 2,
  שלוש: 3, שלושה: 3, שלש: 3, שלשה: 3, שלושת: 3,
  ארבע: 4, ארבעה: 4, ארבעת: 4,
  חמש: 5, חמישה: 5, חמשה: 5, חמשת: 5,
  שש: 6, שישה: 6, ששה: 6, ששת: 6,
  שבע: 7, שבעה: 7, שבעת: 7,
  שמונה: 8, שמונת: 8,
  תשע: 9, תשעה: 9, תשעת: 9,
  עשר: 10, עשרה: 10, עשרת: 10,
};

const TENS: Record<string, number> = {
  עשרים: 20, שלושים: 30, שלשים: 30, ארבעים: 40, חמישים: 50, שישים: 60, ששים: 60,
  שבעים: 70, שמונים: 80, תשעים: 90, מאה: 100,
};

/** "חמש עשרה", "חמישה עשר", "שתים עשרה" … */
const TEENS: Record<string, number> = {};
for (const [w, v] of Object.entries(UNITS)) {
  if (v >= 1 && v <= 9) {
    TEENS[`${w} עשרה`] = 10 + v;
    TEENS[`${w} עשר`] = 10 + v;
  }
}

const FRACTION_WORDS: Record<string, number> = {
  "שלושת רבעי": 0.75, "שלושה רבעי": 0.75, "שלושת רבעים": 0.75, "שלושה רבעים": 0.75,
  "שני שלישי": 2 / 3, "שני שלישים": 2 / 3,
  חצי: 0.5, מחצית: 0.5, רבע: 0.25, שליש: 1 / 3,
};

const UNICODE_FRACTIONS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };

const alt = (words: string[]) =>
  [...words].sort((a, b) => b.length - a.length).map((w) => w.replace(/ /g, "\\s+")).join("|");

const DIGIT_NUM = String.raw`\d+(?:[.,]\d+)?(?:\s*[½¼¾⅓⅔])?|\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|[½¼¾⅓⅔]`;
const WORD_NUM = `(?:${alt(Object.keys(TENS))})(?:\\s+ו[-־]?\\s*(?:${alt(Object.keys(UNITS))}))?|${alt(Object.keys(TEENS))}|${alt(Object.keys(UNITS))}`;
const NUM = `(?:${DIGIT_NUM}|${WORD_NUM})`;
const FRAC_WORD = alt(Object.keys(FRACTION_WORDS));
/** "וחצי", "ו-רבע", "ושלושה רבעים" */
const AND_FRACTION = `\\s*ו[-־]?\\s*(?:${FRAC_WORD})`;

function wordValue(raw: string): number | null {
  const s = raw.replace(/\s+/g, " ").trim();
  if (s in TEENS) return TEENS[s];
  if (s in UNITS) return UNITS[s];
  if (s in TENS) return TENS[s];
  const m = s.match(/^(\S+) ו-?־?\s*(\S+)$/);
  if (m && m[1] in TENS && m[2] in UNITS) return TENS[m[1]] + UNITS[m[2]];
  return null;
}

function fractionWordValue(raw: string): number | null {
  const s = raw.replace(/\s+/g, " ").trim();
  return FRACTION_WORDS[s] ?? null;
}

/** Parses a number token (digits, fraction, word). */
function numberValue(raw: string): number | null {
  const s = raw.replace(/\s+/g, " ").trim().replace(",", ".");
  if (s in UNICODE_FRACTIONS) return UNICODE_FRACTIONS[s];
  let m = s.match(/^(\d+(?:\.\d+)?)\s*([½¼¾⅓⅔])$/);
  if (m) return parseFloat(m[1]) + UNICODE_FRACTIONS[m[2]];
  m = s.match(/^(\d+) (\d+)\s*\/\s*(\d+)$/);
  if (m) return +m[1] + +m[2] / +m[3];
  m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (m) return +m[2] ? +m[1] / +m[2] : null;
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  return wordValue(s) ?? fractionWordValue(s);
}

/** Parses "וחצי" / "ורבע" suffixes → 0.5 / 0.25, else 0. */
function andFractionValue(raw: string | undefined): number {
  if (!raw) return 0;
  const m = raw.match(new RegExp(`ו[-־]?\\s*(${FRAC_WORD})`, "u"));
  return m ? (fractionWordValue(m[1]) ?? 0) : 0;
}

/* ------------------------------------------------------------------ units */

type UnitKind = "sec" | "min" | "hour";
const UNIT_SECONDS: Record<UnitKind, number> = { sec: 1, min: 60, hour: 3600 };

const UNIT_FORMS: Record<UnitKind, { any: string[]; singular: string[] }> = {
  sec: { any: ["שניות", "שנייה", "שניה", "שנ׳", "שנ'", "sec", "secs", "seconds", "second"], singular: ["שנייה", "שניה"] },
  min: { any: ["דקות", "דקה", "דק׳", "דק'", "דק.", "דק", "min", "mins", "minutes", "minute"], singular: ["דקה"] },
  hour: { any: ["שעות", "שעה", "שע׳", "שע'", "hours", "hour", "hrs", "hr"], singular: ["שעה"] },
};

function unitKind(raw: string): UnitKind | null {
  const s = raw.toLowerCase();
  for (const k of Object.keys(UNIT_FORMS) as UnitKind[]) if (UNIT_FORMS[k].any.includes(s)) return k;
  return null;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const UNIT_ANY = Object.values(UNIT_FORMS)
  .flatMap((u) => u.any)
  .sort((a, b) => b.length - a.length)
  .map(esc)
  .join("|");
const UNIT_SINGULAR = Object.values(UNIT_FORMS)
  .flatMap((u) => u.singular)
  .map(esc)
  .join("|");

/* --------------------------------------------------------------- patterns */

// Left boundary: not inside a word/number. Then optional attached Hebrew prefix letters
// (ו, כ, ל, ב, מ: "כ-25", "כעשר", "לחצי", "ו-20", "מדקה"). ה is excluded on purpose:
// "השנייה" is the ordinal "the second", not a duration.
const LB = String.raw`(?<![\p{L}\p{N}./])`;
const PREFIX = String.raw`((?:[ובכלמ]{1,2}[-־]?)?)`;
// Right boundary after a unit: not followed by a letter ("דקות" ≠ "דקותיים", "דק" ≠ "דקיק").
const RB = String.raw`(?![\p{L}])`;

// Each pattern: group 1 = prefix, named groups for parts.
const PATTERNS: { re: RegExp; kind: "number" | "range" | "fraction" | "implicit" | "twoHours" | "night" }[] = [
  // "בין 20 ל-25 דקות"
  {
    kind: "range",
    re: new RegExp(`${LB}${PREFIX}בין\\s+(?<a>${NUM})\\s+ל[-־]?\\s*(?<b>${NUM})\\s*(?<unit>${UNIT_ANY})${RB}`, "gu"),
  },
  // "20-25 דקות", "20 עד 25 דקות", "שלוש או ארבע דקות"
  {
    kind: "range",
    re: new RegExp(
      `${LB}${PREFIX}(?<a>${NUM})\\s*(?:-|–|—|עד|או)\\s*(?<b>${NUM})\\s*(?<unit>${UNIT_ANY})${RB}`,
      "gu",
    ),
  },
  // "25 דקות", "שתי דקות", "2 וחצי דקות", "3 דקות וחצי", "עשרים וחמש דקות"
  {
    kind: "number",
    re: new RegExp(
      `${LB}${PREFIX}(?<n>${NUM})(?<andA>${AND_FRACTION})?\\s*(?<unit>${UNIT_ANY})${RB}(?<andB>${AND_FRACTION}${RB})?`,
      "gu",
    ),
  },
  // "חצי שעה", "רבע שעה", "שלושת רבעי שעה", "לחצי דקה"
  {
    kind: "fraction",
    re: new RegExp(`${LB}${PREFIX}(?<f>${FRAC_WORD})\\s+(?<unit>${UNIT_SINGULAR}|${UNIT_ANY})${RB}`, "gu"),
  },
  // "שעתיים", "כשעתיים וחצי"
  { kind: "twoHours", re: new RegExp(`${LB}${PREFIX}שעתיים${RB}(?<andB>${AND_FRACTION}${RB})?`, "gu") },
  // "דקה", "שעה אחת", "שעה וחצי", "במשך דקה", "לשעה"
  {
    kind: "implicit",
    re: new RegExp(
      `${LB}${PREFIX}(?<unit>${UNIT_SINGULAR})${RB}(?<one>\\s+(?:אחת|אחד)${RB})?(?<andB>${AND_FRACTION}${RB})?`,
      "gu",
    ),
  },
  // Overnight: "למשך הלילה", "כל הלילה", "לילה שלם"
  { kind: "night", re: new RegExp(`${LB}()(?:למשך\\s+(?:ה)?לילה|כל\\s+הלילה|לילה\\s+שלם|overnight)${RB}`, "gu") },
];

/** Words that, right before a bare "דקה"/"שנייה", show it's an amount of time. */
const TIME_CONTEXT = new Set([
  "במשך", "למשך", "תוך", "בתוך", "עוד", "כעבור", "אחרי", "לאחר", "כמעט", "בערך", "רק", "לפחות", "מקסימום",
  "חכו", "חכה", "חכי", "לחכות", "המתינו", "המתן", "להמתין", "להשרות", "לאפות", "לצלות", "לבשל", "לערבב",
]);

/**
 * "דקה" is also the adjective "thin" (שכבה דקה) and "שנייה" also means "second (ordinal)"
 * (פעם שנייה). A bare singular unit with no number counts as a duration only when the
 * context says so.
 */
function implicitUnitIsTime(text: string, start: number, prefix: string, unit: string, hasExtra: boolean): boolean {
  if (unit === "שעה") {
    // "בשעה 8" is a clock time, not a duration.
    return !/^\s*\d/.test(text.slice(start + prefix.length + unit.length));
  }
  if (hasExtra || prefix) return true; // "דקה אחת", "דקה וחצי", "לדקה", "כדקה"
  const before = text.slice(0, start).trimEnd();
  const prevWord = before.split(/[\s,.;:()]+/).pop() ?? "";
  if (!prevWord) return true; // starts the sentence: "דקה על אש גבוהה"
  if (TIME_CONTEXT.has(prevWord)) return true;
  if (prevWord === "פעם" || prevWord === "בפעם") return false;
  // Adjective position after a feminine noun ("שכבה דקה", "מחבת דקה").
  return !/[הת]$/.test(prevWord);
}

/* ----------------------------------------------------------------- labels */

function trimNum(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  for (const [sym, v] of Object.entries(UNICODE_FRACTIONS)) {
    if (Math.abs(frac - v) < 0.01) return whole ? `${whole}${sym}` : sym;
  }
  return String(Math.round(n * 100) / 100);
}

/** Human Hebrew label: "30 שנ׳", "דקה", "5 דק׳", "1½ דק׳", "שעה", "1½ שעות", "שעה ו-20 דק׳". */
export function formatDurationLabel(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} שנ׳`;
  if (seconds < 3600) {
    const m = seconds / 60;
    if (Number.isInteger(m) || Math.abs(m * 2 - Math.round(m * 2)) < 1e-9 || Math.abs(m * 4 - Math.round(m * 4)) < 1e-9) {
      return m === 1 ? "דקה" : `${trimNum(m)} דק׳`;
    }
    const mm = Math.floor(m);
    return `${mm} דק׳ ו-${Math.round(seconds - mm * 60)} שנ׳`;
  }
  const h = seconds / 3600;
  if (Math.abs(h * 4 - Math.round(h * 4)) < 1e-9) return h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${trimNum(h)} שעות`;
  const hh = Math.floor(h);
  const rest = Math.round((seconds - hh * 3600) / 60);
  return `${hh === 1 ? "שעה" : hh === 2 ? "שעתיים" : `${hh} שעות`} ו-${rest} דק׳`;
}

/* ------------------------------------------------------------------- main */

interface RawMatch {
  start: number; // index of the match including prefix
  textStart: number; // index after the prefix
  end: number;
  prefix: string;
  seconds: number;
  maxSeconds: number;
  unitSeconds: number;
}

const NIGHT_SECONDS = 8 * 3600;

/** All durations mentioned in the text, in order of appearance. */
export function detectDurations(input: string): DetectedDuration[] {
  if (!input) return [];
  // Strip niqqud and normalise quotes so patterns stay simple, keeping a map from
  // each normalised character back to its position in `input`.
  let text = "";
  const toInput: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (/[\u0591-\u05BD\u05BF-\u05C7]/.test(c)) continue; // niqqud & cantillation (keeps maqaf U+05BE)
    text += /[״“”]/.test(c) ? '"' : /[׳‘’`']/.test(c) ? "׳" : c;
    toInput.push(i);
  }
  toInput.push(input.length);

  const found: RawMatch[] = [];
  for (const { re, kind } of PATTERNS) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const g = m.groups ?? {};
      const prefix = m[1] ?? "";
      const start = m.index!;
      const end = start + m[0].length;
      let seconds: number | null = null;
      let maxSeconds: number | null = null;
      let unitSeconds = 0;

      if (kind === "night") {
        seconds = maxSeconds = NIGHT_SECONDS;
        unitSeconds = 3600;
      } else if (kind === "twoHours") {
        seconds = maxSeconds = (2 + andFractionValue(g.andB)) * 3600;
        unitSeconds = 3600;
      } else {
        const unit = unitKind(g.unit ?? "");
        if (!unit) continue;
        unitSeconds = UNIT_SECONDS[unit];
        if (kind === "number") {
          const n = numberValue(g.n);
          if (n == null) continue;
          seconds = maxSeconds = (n + andFractionValue(g.andA) + andFractionValue(g.andB)) * unitSeconds;
        } else if (kind === "range") {
          const a = numberValue(g.a);
          const b = numberValue(g.b);
          if (a == null || b == null) continue;
          seconds = Math.min(a, b) * unitSeconds;
          maxSeconds = Math.max(a, b) * unitSeconds;
        } else if (kind === "fraction") {
          const f = fractionWordValue(g.f);
          if (f == null) continue;
          seconds = maxSeconds = f * unitSeconds;
        } else if (kind === "implicit") {
          if (!implicitUnitIsTime(text, start, prefix, g.unit, Boolean(g.one || g.andB))) continue;
          seconds = maxSeconds = (1 + andFractionValue(g.andB)) * unitSeconds;
        }
      }
      if (seconds == null || maxSeconds == null || !(seconds > 0)) continue;
      found.push({ start, textStart: start + prefix.length, end, prefix, seconds, maxSeconds, unitSeconds });
    }
  }

  // Resolve overlaps: earlier patterns (ranges, explicit numbers) win; then prefer longer.
  const chosen: RawMatch[] = [];
  for (const m of found) {
    if (chosen.some((c) => m.start < c.end && c.start < m.end)) continue;
    chosen.push(m);
  }
  chosen.sort((a, b) => a.start - b.start);

  // Merge compounds: "שעה ו-20 דקות", "2 שעות ועשרים דקות", "דקה ו-30 שניות".
  const merged: RawMatch[] = [];
  for (const m of chosen) {
    const prev = merged[merged.length - 1];
    if (prev && prev.seconds === prev.maxSeconds && m.seconds === m.maxSeconds && m.unitSeconds < prev.unitSeconds) {
      const gap = text.slice(prev.end, m.start) + m.prefix;
      if (/^\s*ו[-־]?\s*$/.test(gap)) {
        merged[merged.length - 1] = {
          ...prev,
          end: m.end,
          seconds: prev.seconds + m.seconds,
          maxSeconds: prev.maxSeconds + m.maxSeconds,
          unitSeconds: m.unitSeconds,
        };
        continue;
      }
    }
    merged.push(m);
  }

  return merged.map((m) => {
    const seconds = Math.round(m.seconds);
    const maxSeconds = Math.round(m.maxSeconds);
    const label =
      maxSeconds > seconds
        ? rangeLabel(seconds, maxSeconds)
        : formatDurationLabel(seconds);
    const from = toInput[m.textStart];
    const to = toInput[m.end - 1] + 1;
    return { seconds, maxSeconds, text: input.slice(from, to), index: from, label };
  });
}

// A plain hyphen keeps "20-25" in order inside right-to-left text; an en dash would let the
// bidi algorithm flip it to "25–20".
function rangeLabel(a: number, b: number): string {
  if (b < 3600 && a >= 60 && a % 60 === 0 && b % 60 === 0) return `${a / 60}-${b / 60} דק׳`;
  return `${formatDurationLabel(a)} עד ${formatDurationLabel(b)}`;
}

