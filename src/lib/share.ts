/**
 * Recipe sharing without a server: the recipe itself travels inside the link.
 *
 *   https://host/<base>/#share=<payload>
 *
 * The payload is compact JSON, deflate-compressed when the browser supports
 * CompressionStream, then base64url-encoded. It lives in the URL *hash*, so it
 * never reaches a server, works with any static host and can't 404.
 * Decoding validates everything: a shared link is untrusted input.
 *
 * Pure TS (no DOM, relative .ts imports only) so it can be unit-tested in Node.
 */
import type { ParsedRecipe } from "./types.ts";

export const SHARE_PARAM = "share";
const VERSION = 1;

/** A recipe as carried in a link. */
export interface SharedRecipe extends ParsedRecipe {
  sourceUrl?: string;
}

/** Compact wire format: short keys and ingredient tuples keep links short. */
interface Wire {
  v: number;
  r: { t: string; i: [string, string, string][]; s: string[]; u?: string }[];
}

export const LIMITS = {
  /** Characters in the encoded payload (WhatsApp and browsers handle far more, but stay sane). */
  payload: 60_000,
  /** Decompressed JSON size. */
  json: 400_000,
  recipes: 20,
  ingredients: 200,
  steps: 100,
  text: 2_000,
};

export type ShareErrorKind = "empty" | "malformed" | "too_large" | "unsupported" | "no_recipes";

export class ShareError extends Error {
  kind: ShareErrorKind;
  constructor(kind: ShareErrorKind, message?: string) {
    super(message ?? shareErrorMessage(kind));
    this.name = "ShareError";
    this.kind = kind;
  }
}

export function shareErrorMessage(kind: ShareErrorKind): string {
  switch (kind) {
    case "empty":
    case "malformed":
      return "הקישור לא תקין או שנקטע בהעתקה. בקשו מהשולח לשתף את המתכון שוב (עדיף בכפתור „העתק קישור”).";
    case "too_large":
      return "הקישור ארוך מדי ולא ניתן לפתוח אותו.";
    case "unsupported":
      return "הקישור נוצר בגרסה חדשה יותר של האפליקציה, או שהדפדפן ישן מדי. עדכנו את הדפדפן ונסו שוב.";
    case "no_recipes":
      return "לא נמצא מתכון בקישור.";
  }
}

// ---------- base64url ----------

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new ShareError("malformed");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    throw new ShareError("malformed");
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- compression ----------

const canCompress = () => typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, max: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
  void writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      void reader.cancel().catch(() => {});
      throw new ShareError("too_large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

// ---------- encode ----------

function toWire(recipes: SharedRecipe[]): Wire {
  return {
    v: VERSION,
    r: recipes.map((r) => ({
      t: r.title,
      i: r.ingredients.map((i) => [i.name, i.amount, i.unit] as [string, string, string]),
      s: r.steps.map((s) => s.instruction),
      ...(r.sourceUrl ? { u: r.sourceUrl } : {}),
    })),
  };
}

/**
 * Encodes recipes into a URL-safe payload: "z" + deflate + base64url, or "j" + base64url JSON
 * where compression isn't available.
 */
export async function encodeRecipes(recipes: SharedRecipe[]): Promise<string> {
  if (recipes.length === 0) throw new ShareError("no_recipes");
  const json = new TextEncoder().encode(JSON.stringify(toWire(recipes)));
  if (canCompress()) {
    try {
      return "z" + bytesToBase64Url(await pipe(json, new CompressionStream("deflate-raw"), Infinity));
    } catch {
      // fall through to the uncompressed form
    }
  }
  return "j" + bytesToBase64Url(json);
}

// ---------- decode + validate ----------

function str(v: unknown, max = LIMITS.text): string {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return "";
  // Drop control characters (keep newlines/tabs), trim, cap length.
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}

/** Only http(s) links are kept: the source URL is rendered as a link. */
export function safeHttpUrl(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length > 2_000) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function validateWire(data: unknown): SharedRecipe[] {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ShareError("malformed");
  const w = data as Record<string, unknown>;
  if (typeof w.v !== "number") throw new ShareError("malformed");
  if (w.v > VERSION) throw new ShareError("unsupported");
  if (!Array.isArray(w.r)) throw new ShareError("malformed");
  if (w.r.length > LIMITS.recipes) throw new ShareError("too_large");

  const recipes: SharedRecipe[] = [];
  for (const raw of w.r) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const ingIn = Array.isArray(r.i) ? r.i.slice(0, LIMITS.ingredients) : [];
    const stepsIn = Array.isArray(r.s) ? r.s.slice(0, LIMITS.steps) : [];
    const ingredients = ingIn
      .filter(Array.isArray)
      .map((t: unknown[]) => ({ name: str(t[0], 300), amount: str(t[1], 50), unit: str(t[2], 50) }))
      .filter((i) => i.name);
    const steps = stepsIn
      .map((s) => str(s))
      .filter(Boolean)
      .map((instruction, idx) => ({ stepNumber: idx + 1, instruction }));
    const title = str(r.t, 200);
    if (!title && !ingredients.length && !steps.length) continue;
    const sourceUrl = safeHttpUrl(r.u);
    recipes.push({ title: title || "מתכון ששותף", ingredients, steps, ...(sourceUrl ? { sourceUrl } : {}) });
  }
  if (!recipes.length) throw new ShareError("no_recipes");
  return recipes;
}

/** Decodes and validates a payload made by encodeRecipes. Throws ShareError. */
export async function decodeRecipes(payload: string): Promise<SharedRecipe[]> {
  // Links pasted from chat apps sometimes pick up whitespace or a trailing punctuation mark.
  const p = payload.trim().replace(/[\s.,;:!?)\]}'"”’»]+$/u, "");
  if (!p) throw new ShareError("empty");
  if (p.length > LIMITS.payload) throw new ShareError("too_large");
  const kind = p[0];
  const bytes = base64UrlToBytes(p.slice(1));
  let json: Uint8Array;
  if (kind === "z") {
    if (!canCompress()) throw new ShareError("unsupported");
    try {
      json = await pipe(bytes, new DecompressionStream("deflate-raw"), LIMITS.json);
    } catch (err) {
      if (err instanceof ShareError) throw err;
      throw new ShareError("malformed");
    }
  } else if (kind === "j") {
    if (bytes.length > LIMITS.json) throw new ShareError("too_large");
    json = bytes;
  } else {
    throw new ShareError(/^[A-Za-z0-9]$/.test(kind) ? "unsupported" : "malformed");
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
  } catch {
    throw new ShareError("malformed");
  }
  return validateWire(data);
}

// ---------- links & messages ----------

/** The payload from a location hash ("#share=…"), or null when the hash isn't a share link. */
export function payloadFromHash(hash: string): string | null {
  const h = hash.replace(/^#/, "");
  const m = h.match(new RegExp(`(?:^|&)${SHARE_PARAM}=([^&]*)`));
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/** appRoot: absolute URL of the app's home page, e.g. "https://me.github.io/Recipes/". */
export function buildShareUrl(appRoot: string, payload: string): string {
  const root = appRoot.endsWith("/") ? appRoot : `${appRoot}/`;
  return `${root}#${SHARE_PARAM}=${payload}`;
}

export function shareMessage(recipes: { title: string }[], url: string): string {
  const intro =
    recipes.length === 1
      ? `🍲 שיתפו איתך מתכון: *${recipes[0].title}*`
      : `🍲 שיתפו איתך ${recipes.length} מתכונים: ${recipes.map((r) => `*${r.title}*`).join(", ")}`;
  return `${intro}\nלחצו על הקישור כדי לראות ${recipes.length === 1 ? "אותו" : "אותם"} ולהוסיף לספר המתכונים שלכם:\n${url}`;
}

export function whatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
