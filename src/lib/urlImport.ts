/**
 * Import a recipe from a web page, entirely from the browser.
 *  1. Jina Reader (r.jina.ai) renders the page and returns clean Markdown, with CORS.
 *  2. Fallback: AllOrigins (api.allorigins.win/raw) proxies the raw HTML, which is
 *     turned into text here (schema.org Recipe JSON-LD is used when the page has it).
 * The resulting text is then parsed by the active AI provider (see parseRecipe.ts).
 *
 * No DOM APIs, so the helpers can be unit-tested in Node.
 */

export type UrlImportErrorKind = "invalid_url" | "offline" | "fetch_failed" | "no_content";

export class UrlImportError extends Error {
  kind: UrlImportErrorKind;
  constructor(kind: UrlImportErrorKind, message: string) {
    super(message);
    this.name = "UrlImportError";
    this.kind = kind;
  }
}

const FALLBACK_HINT = "אפשר להעתיק את טקסט המתכון מהדף ולהדביק בלשונית „טקסט”, או לצלם מסך ולהעלות בלשונית „תמונה”.";

export function urlImportMessage(kind: UrlImportErrorKind): string {
  switch (kind) {
    case "invalid_url":
      return "הקישור לא תקין. ודאו שהעתקתם כתובת מלאה של דף מתכון (מתחילה ב-https://).";
    case "offline":
      return "אין חיבור לאינטרנט. ייבוא מקישור דורש חיבור.";
    case "fetch_failed":
      return `לא הצלחנו להוריד את הדף (ייתכן שהאתר חוסם גישה אוטומטית או שהוא דורש התחברות). ${FALLBACK_HINT}`;
    case "no_content":
      return `הדף נטען אבל לא נמצא בו תוכן שאפשר לקרוא. ${FALLBACK_HINT}`;
  }
}

/** Accepts "example.com/x" or a URL inside shared text ("Look at this! https://…"). */
export function normalizeUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const found = trimmed.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? (/\s/.test(trimmed) ? null : trimmed);
  if (!found) return null;
  const candidate = /^https?:\/\//i.test(found) ? found : `https://${found}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") || u.hostname.startsWith(".") || u.hostname.endsWith(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// ---------- HTML → text ----------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "—", hellip: "…",
  frac12: "½", frac14: "¼", frac34: "¾", deg: "°", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", times: "×",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Readable text from HTML: drops scripts, styles, nav/header/footer and markup; keeps line structure. */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer|form|button|select)\b[\s\S]*?<\/\1\s*>/gi, " ");
  // Prefer the main content when the page marks it.
  const main = s.match(/<(main|article)\b[\s\S]*<\/\1\s*>/i)?.[0];
  if (main && main.length > 500) s = main;
  s = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|section|article|li|ul|ol|h[1-6]|tr|table|header|figure|blockquote)\s*>/gi, "\n")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ");
  return tidy(decodeEntities(s));
}

function tidy(s: string): string {
  return s
    .replace(/\r/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Strips Markdown images and link targets (tokens the model doesn't need). */
export function cleanMarkdown(md: string): string {
  return tidy(
    md
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
      .replace(/^\s*\[\s*\]\s*$/gm, ""),
  );
}

// ---------- schema.org Recipe (JSON-LD) ----------

export interface JsonLdRecipe {
  title: string;
  ingredients: string[];
  /** Instruction lines; section headings are kept as "— name —". */
  steps: string[];
  yield?: string;
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v == null ? [] : [v];
}

function isRecipeNode(n: unknown): n is Record<string, unknown> {
  if (!n || typeof n !== "object") return false;
  const t = (n as Record<string, unknown>)["@type"];
  return asArray(t).some((x) => typeof x === "string" && /(^|\/)Recipe$/i.test(x));
}

function findRecipe(node: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 6 || !node || typeof node !== "object") return null;
  if (isRecipeNode(node)) return node;
  const children = Array.isArray(node)
    ? node
    : [(node as Record<string, unknown>)["@graph"], (node as Record<string, unknown>).mainEntity].filter(Boolean);
  for (const child of children.flatMap(asArray)) {
    const hit = findRecipe(child, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function text(v: unknown): string {
  if (typeof v === "string") return tidy(htmlToTextInline(v));
  if (typeof v === "number") return String(v);
  return "";
}

function htmlToTextInline(s: string): string {
  return decodeEntities(s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "));
}

function instructionLines(v: unknown, out: string[], depth = 0) {
  if (depth > 4) return;
  if (typeof v === "string") {
    for (const line of text(v).split(/\n+/)) if (line.trim()) out.push(line.trim());
    return;
  }
  for (const item of asArray(v)) {
    if (typeof item === "string") {
      instructionLines(item, out, depth + 1);
    } else if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      const types = asArray(o["@type"]).map(String);
      if (types.includes("HowToSection") || (o.itemListElement && !o.text)) {
        const name = text(o.name);
        if (name) out.push(`— ${name} —`);
        instructionLines(o.itemListElement, out, depth + 1);
      } else {
        const t = text(o.text) || text(o.name) || text(o.description);
        if (t) out.push(t.replace(/\s*\n\s*/g, " "));
      }
    }
  }
}

/** Finds a schema.org Recipe in the page's JSON-LD blocks. */
export function extractJsonLdRecipe(html: string): JsonLdRecipe | null {
  const blocks = html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi);
  for (const [, body] of blocks) {
    let data: unknown;
    try {
      data = JSON.parse(body.trim());
    } catch {
      try {
        // Some sites HTML-escape the JSON or leave raw newlines inside strings.
        data = JSON.parse(decodeEntities(body.trim()).replace(/[\n\r\t]+/g, " "));
      } catch {
        continue;
      }
    }
    const r = findRecipe(data);
    if (!r) continue;
    const ingredients = asArray(r.recipeIngredient ?? r.ingredients).map(text).filter(Boolean);
    const steps: string[] = [];
    instructionLines(r.recipeInstructions, steps);
    if (!ingredients.length && !steps.length) continue;
    const y = asArray(r.recipeYield).map(text).filter(Boolean)[0];
    return { title: text(r.name), ingredients, steps, ...(y ? { yield: y } : {}) };
  }
  return null;
}

export function jsonLdToText(r: JsonLdRecipe): string {
  return [
    r.title,
    r.yield ? `Yield: ${r.yield}` : "",
    "",
    "Ingredients:",
    ...r.ingredients.map((i) => `- ${i}`),
    "",
    "Instructions:",
    ...r.steps.map((s, i) => (s.startsWith("— ") ? s : `${i + 1}. ${s}`)),
  ]
    .filter((l, i, a) => l || a[i - 1])
    .join("\n")
    .trim();
}

// ---------- trimming ----------

const RECIPE_MARKERS = /(מצרכים|רכיבים|החומרים|חומרים:|ingredients|zutaten|ingrédients|ingredientes)/i;

/**
 * Keeps the part of a long page most likely to hold the recipe: from a little before the
 * first "ingredients" heading, up to `max` characters. Short text is returned unchanged.
 */
export function focusRecipeText(s: string, max = 24_000): string {
  if (s.length <= max) return s;
  const m = RECIPE_MARKERS.exec(s);
  const start = m ? Math.max(0, m.index - 2_000) : 0;
  return s.slice(start, start + max);
}

// ---------- fetching ----------

export const JINA_READER = "https://r.jina.ai/";
export const ALLORIGINS_RAW = "https://api.allorigins.win/raw?url=";

const MIN_USEFUL_CHARS = 200;

export interface FetchedPage {
  url: string;
  /** Text to give the model. */
  text: string;
  via: "jina" | "allorigins";
  /** The page had schema.org Recipe data. */
  structured: boolean;
  /** Page title, if known. */
  title?: string;
}

async function getText(url: string, timeoutMs: number): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // A plain GET with no custom headers needs no CORS preflight.
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Jina Reader Markdown: drops its header lines ("Title:", "URL Source:", …) and keeps the title. */
export function parseJinaResponse(body: string): { title?: string; text: string } {
  const title = body.match(/^Title:\s*(.+)$/m)?.[1]?.trim();
  const marker = body.indexOf("Markdown Content:");
  const content = marker >= 0 ? body.slice(marker + "Markdown Content:".length) : body;
  return { title, text: cleanMarkdown(content) };
}

function looksBlocked(text: string): boolean {
  return /(just a moment|checking your browser|enable javascript and cookies|access denied|captcha|attention required)/i.test(
    text.slice(0, 1500),
  ) && text.length < 4000;
}

/** Downloads a page as text. Throws UrlImportError. `onStage` reports progress for the UI. */
export async function fetchRecipePage(
  rawUrl: string,
  onStage?: (stage: "jina" | "allorigins") => void,
  timeoutMs = 25_000,
): Promise<FetchedPage> {
  const url = normalizeUrl(rawUrl);
  if (!url) throw new UrlImportError("invalid_url", urlImportMessage("invalid_url"));
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new UrlImportError("offline", urlImportMessage("offline"));
  }

  let sawContent = false;

  onStage?.("jina");
  try {
    const { title, text } = parseJinaResponse(await getText(JINA_READER + url, timeoutMs));
    if (text.length >= MIN_USEFUL_CHARS && !looksBlocked(text)) {
      return { url, text: focusRecipeText(text), via: "jina", structured: false, title };
    }
    sawContent = text.length > 0;
    console.warn(`[url-import] Jina returned too little (${text.length} chars), trying AllOrigins`);
  } catch (err) {
    console.warn("[url-import] Jina Reader failed, trying AllOrigins:", err);
  }

  onStage?.("allorigins");
  try {
    const html = await getText(ALLORIGINS_RAW + encodeURIComponent(url), timeoutMs);
    const ld = extractJsonLdRecipe(html);
    if (ld) return { url, text: jsonLdToText(ld), via: "allorigins", structured: true, title: ld.title };
    const title = decodeEntities(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim() || undefined;
    const text = htmlToText(html);
    if (text.length >= MIN_USEFUL_CHARS && !looksBlocked(text)) {
      return { url, text: focusRecipeText(text), via: "allorigins", structured: false, title };
    }
    sawContent ||= text.length > 0;
  } catch (err) {
    console.warn("[url-import] AllOrigins failed:", err);
  }

  const kind = sawContent ? "no_content" : "fetch_failed";
  throw new UrlImportError(kind, urlImportMessage(kind));
}
