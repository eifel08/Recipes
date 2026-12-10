/**
 * Browser-side Gemini helper (the app is a static PWA with no server).
 * Uses the user's own API key from Settings, discovers usable models with
 * models.list(), retries transient failures with exponential backoff and falls
 * back through a chain of models.
 */
import { ApiError, GoogleGenAI, type GenerateContentParameters } from "@google/genai";

/**
 * Preferred order after the user's model override (Settings). The newest models come first; the 2.x
 * models are long-standing production models with free-tier quota, so they
 * keep parsing working when the newer ones are overloaded (503) or missing (404).
 */
const PREFERRED_MODELS = [
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
];

/** Attempts per model while other models remain; the last model in the chain gets ATTEMPTS_LAST_MODEL. */
const ATTEMPTS_BEFORE_FALLBACK = 2;
const ATTEMPTS_LAST_MODEL = 3;
const BASE_DELAY_MS = 800;
const MAX_DELAY_MS = 8_000;
const REQUEST_TIMEOUT_MS = 60_000;
const LIST_TIMEOUT_MS = 10_000;
/** Stop starting new attempts after this long, so the client isn't left hanging. */
const TOTAL_BUDGET_MS = 90_000;
const CATALOG_TTL_MS = 60 * 60_000; // re-list models hourly
const CATALOG_RETRY_MS = 60_000; // after a failed list, retry listing in a minute
const NOT_FOUND_TTL_MS = 30 * 60_000; // skip a model that 404'd for 30 minutes
/** Extra models discovered via models.list() that may be appended to the chain. */
const MAX_DISCOVERED = 3;

/** Static order: model override from Settings (if set) → PREFERRED_MODELS, without duplicates. */
export function modelCandidates(override?: string): string[] {
  const first = override?.trim().replace(/^models\//, "");
  return [...new Set([first, ...PREFERRED_MODELS].filter((m): m is string => Boolean(m)))];
}

export interface GeminiSettings {
  apiKey: string;
  /** Optional model to try first. */
  model?: string;
}

export interface CatalogModel {
  id: string;
  displayName?: string;
  inputTokenLimit?: number;
}

interface Catalog {
  fetchedAt: number;
  /** Models that support generateContent, keyed by id ("gemini-2.5-flash"). null when listing failed. */
  models: Map<string, CatalogModel> | null;
  error?: string;
}

// In-memory caches for this browser tab. Reset when the API key changes.
let cacheKey = "";
let catalog: Catalog | null = null;
let catalogPromise: Promise<Catalog> | null = null;
const notFoundUntil = new Map<string, number>();

/** Lists models that support generateContent, cached for an hour. Never throws. */
function resetCachesIfKeyChanged(apiKey: string) {
  if (cacheKey === apiKey) return;
  cacheKey = apiKey;
  catalog = null;
  catalogPromise = null;
  notFoundUntil.clear();
}

export async function getModelCatalog(ai: GoogleGenAI, force = false): Promise<Catalog> {
  const now = Date.now();
  if (!force && catalog) {
    const ttl = catalog.models ? CATALOG_TTL_MS : CATALOG_RETRY_MS;
    if (now - catalog.fetchedAt < ttl) return catalog;
  }
  if (catalogPromise) return catalogPromise;

  catalogPromise = (async (): Promise<Catalog> => {
    try {
      const models = new Map<string, CatalogModel>();
      const pager = await ai.models.list({ config: { pageSize: 100, httpOptions: { timeout: LIST_TIMEOUT_MS } } });
      for await (const m of pager) {
        if (!m.name || !m.supportedActions?.includes("generateContent")) continue;
        const id = m.name.replace(/^models\//, "");
        models.set(id, { id, displayName: m.displayName, inputTokenLimit: m.inputTokenLimit });
      }
      console.info(`[gemini] models.list: ${models.size} models support generateContent`);
      return { fetchedAt: Date.now(), models };
    } catch (err) {
      console.warn(`[gemini] models.list failed, using static fallback chain: ${describe(err)}`);
      return { fetchedAt: Date.now(), models: null, error: describe(err) };
    }
  })();

  try {
    catalog = await catalogPromise;
    return catalog;
  } finally {
    catalogPromise = null;
  }
}

/** General-purpose text+image models worth trying when the preferred ones fail. */
function isGeneralFlashModel(id: string): boolean {
  return (
    /^gemini-[\d.]+-flash(-lite)?(-\d{3})?$/.test(id) || /^gemini-[\d.]+-flash(-lite)?-latest$/.test(id)
  );
}

function versionOf(id: string): number {
  return parseFloat(id.match(/^gemini-([\d.]+)/)?.[1] ?? "0");
}

export interface ModelChain {
  chain: string[];
  /** Why each configured model was dropped, for logs and /api/models. */
  skipped: { model: string; reason: string }[];
  discovered: string[];
  catalogAvailable: boolean;
}

/**
 * Builds the ordered list of models to try:
 * GEMINI_MODEL → preferred models that models.list() confirms exist → a few other
 * general "flash" models from the catalog. Models that 404'd recently are skipped.
 * If listing failed, the static chain is used as-is.
 */
export async function resolveModelChain(ai: GoogleGenAI, override?: string): Promise<ModelChain> {
  const { models } = await getModelCatalog(ai);
  const now = Date.now();
  const skipped: ModelChain["skipped"] = [];
  const chain: string[] = [];

  for (const id of modelCandidates(override)) {
    const until = notFoundUntil.get(id);
    if (until && until > now) {
      skipped.push({ model: id, reason: "returned 404 recently" });
      continue;
    }
    if (models && !models.has(id)) {
      skipped.push({ model: id, reason: "not listed by models.list() for this API key" });
      continue;
    }
    chain.push(id);
  }

  const discovered: string[] = [];
  if (models) {
    const extras = [...models.keys()]
      .filter((id) => isGeneralFlashModel(id) && !chain.includes(id) && !(notFoundUntil.get(id)! > now))
      .sort((a, b) => versionOf(b) - versionOf(a) || a.length - b.length)
      .slice(0, MAX_DISCOVERED);
    discovered.push(...extras);
    chain.push(...extras);
  }

  // Never end up with nothing to try: fall back to the static chain.
  if (chain.length === 0) chain.push(...modelCandidates(override));

  return { chain, skipped, discovered, catalogAvailable: Boolean(models) };
}

function rememberNotFound(model: string) {
  notFoundUntil.set(model, Date.now() + NOT_FOUND_TTL_MS);
  catalog?.models?.delete(model);
}

/**
 * Diagnostics for the Settings screen: which models this key can use and the
 * order parsing will try them in. Throws GeminiError (e.g. invalid_key).
 */
export async function getModelReport({ apiKey, model }: GeminiSettings, refresh = false) {
  apiKey = apiKey.trim();
  if (!apiKey) throw new GeminiError("missing_key", "No Gemini API key saved");
  resetCachesIfKeyChanged(apiKey);
  const ai = new GoogleGenAI({ apiKey });
  // Listing models is also the cheapest way to validate the key: surface auth errors.
  try {
    await ai.models.list({ config: { pageSize: 1, httpOptions: { timeout: LIST_TIMEOUT_MS } } });
  } catch (err) {
    const c = classifyError(err);
    throw new GeminiError(c.kind, describe(err), c.status);
  }
  const cat = await getModelCatalog(ai, refresh);
  const resolved = await resolveModelChain(ai, model);
  const now = Date.now();
  return {
    modelOverride: model?.trim() || null,
    preferred: PREFERRED_MODELS,
    ...resolved,
    recentlyNotFound: [...notFoundUntil.entries()]
      .filter(([, until]) => until > now)
      .map(([model, until]) => ({ model, retryAfterSeconds: Math.round((until - now) / 1000) })),
    catalog: cat.models
      ? {
          fetchedAt: new Date(cat.fetchedAt).toISOString(),
          generateContentModels: [...cat.models.values()].sort((a, b) => a.id.localeCompare(b.id)),
        }
      : { fetchedAt: new Date(cat.fetchedAt).toISOString(), error: cat.error ?? "unavailable" },
  };
}

export type GeminiErrorKind =
  | "missing_key" // GEMINI_API_KEY not set
  | "invalid_key" // key rejected / no permission
  | "overloaded" // 503 UNAVAILABLE, 500, 504, network errors: Google-side, temporary
  | "rate_limited" // 429 per-minute limit
  | "quota_exceeded" // 429 daily / free-tier quota used up
  | "model_not_found" // 404 or model doesn't support generateContent
  | "bad_request" // 400 that isn't about the key (e.g. unreadable image)
  | "blocked" // response blocked by safety filters / empty
  | "unknown";

export class GeminiError extends Error {
  constructor(
    public kind: GeminiErrorKind,
    message: string,
    public status?: number,
    public model?: string,
    /** Every failure along the way, for server logs. */
    public attempts: string[] = [],
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

interface Classified {
  kind: GeminiErrorKind;
  status?: number;
  /** Worth retrying on the same model. */
  retry: boolean;
  /** Worth moving on to the next model. */
  fallback: boolean;
  /** Server-suggested delay (from RetryInfo), if any. */
  retryAfterMs?: number;
}

function parseRetryDelay(message: string): number | undefined {
  // RetryInfo in the error body looks like: "retryDelay":"17s" or "retryDelay":"1.5s"
  const m = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.round(parseFloat(m[1]) * 1000) : undefined;
}

export function classifyError(err: unknown): Classified {
  if (err instanceof ApiError) {
    const status = err.status;
    const msg = err.message ?? "";
    const lower = msg.toLowerCase();

    if (status === 404 || /not_found|is not found|not supported for generatecontent|unknown model/.test(lower)) {
      return { kind: "model_not_found", status, retry: false, fallback: true };
    }
    if (
      status === 401 ||
      status === 403 ||
      /api key not valid|api_key_invalid|invalid api key|permission_denied|unauthenticated/.test(lower)
    ) {
      return { kind: "invalid_key", status, retry: false, fallback: false };
    }
    if (status === 429 || /resource_exhausted/.test(lower)) {
      // Daily / free-tier quota: retrying the same model won't help soon, but another model has its own quota.
      const daily = /perday|per day|per_day|daily|free_tier|limit: 0|billing/.test(lower);
      const retryAfterMs = parseRetryDelay(msg);
      return {
        kind: daily ? "quota_exceeded" : "rate_limited",
        status,
        retry: !daily && (retryAfterMs == null || retryAfterMs <= MAX_DELAY_MS),
        fallback: true,
        retryAfterMs,
      };
    }
    if (status === 503 || status === 500 || status === 502 || status === 504 || /unavailable|overloaded|deadline/.test(lower)) {
      return { kind: "overloaded", status, retry: true, fallback: true };
    }
    if (status === 400) {
      return { kind: "bad_request", status, retry: false, fallback: false };
    }
    return { kind: "unknown", status, retry: false, fallback: true };
  }

  // fetch failures, socket resets and timeouts surface as plain Errors.
  if (err instanceof Error && /fetch failed|network|econnreset|etimedout|socket|aborted|timeout/i.test(err.message + err.name)) {
    return { kind: "overloaded", retry: true, fallback: true };
  }
  return { kind: "unknown", retry: false, fallback: false };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function backoffMs(attempt: number, hint?: number): number {
  const exp = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1));
  const jittered = exp / 2 + Math.random() * (exp / 2);
  return Math.min(MAX_DELAY_MS, Math.max(jittered, hint ?? 0));
}

function describe(err: unknown): string {
  if (err instanceof ApiError) return `ApiError ${err.status}: ${err.message}`;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

/** Which failure is the most useful to report when every model failed. */
const KIND_PRIORITY: GeminiErrorKind[] = [
  "invalid_key",
  "quota_exceeded",
  "rate_limited",
  "overloaded",
  "bad_request",
  "model_not_found",
  "blocked",
  "unknown",
];

/**
 * Calls generateContent with retries and model fallback.
 * Returns the response text plus the model that produced it.
 */
export async function generateWithFallback(
  settings: GeminiSettings,
  request: Omit<GenerateContentParameters, "model">,
): Promise<{ text: string; model: string }> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) throw new GeminiError("missing_key", "No Gemini API key saved");
  resetCachesIfKeyChanged(apiKey);

  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: REQUEST_TIMEOUT_MS } });
  const started = Date.now();
  const log: string[] = [];
  const failures: Classified[] = [];
  let last: { c: Classified; model: string; err: unknown } | null = null;

  const { chain, skipped } = await resolveModelChain(ai, settings.model);
  if (skipped.length) {
    console.info(`[gemini] skipping: ${skipped.map((s) => `${s.model} (${s.reason})`).join(", ")}`);
  }

  for (const [index, model] of chain.entries()) {
    const isLast = index === chain.length - 1;
    const maxAttempts = isLast ? ATTEMPTS_LAST_MODEL : ATTEMPTS_BEFORE_FALLBACK;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await ai.models.generateContent({ ...request, model });
        const text = res.text;
        if (!text) {
          const reason = res.promptFeedback?.blockReason ?? res.candidates?.[0]?.finishReason ?? "empty response";
          throw new GeminiError("blocked", `Gemini returned no text (${reason})`, undefined, model);
        }
        if (log.length) console.info(`[gemini] succeeded with ${model} (attempt ${attempt}) after: ${log.join(" | ")}`);
        return { text, model };
      } catch (err) {
        if (err instanceof GeminiError) {
          // Blocked/empty: another model may behave differently, retrying the same one rarely helps.
          log.push(`${model}#${attempt} blocked: ${err.message}`);
          console.warn(`[gemini] ${model} attempt ${attempt}: ${err.message}`);
          last = { c: { kind: "blocked", retry: false, fallback: true }, model, err };
          failures.push(last.c);
          break;
        }

        const c = classifyError(err);
        last = { c, model, err };
        failures.push(c);
        log.push(`${model}#${attempt} ${c.kind}${c.status ? ` (${c.status})` : ""}`);
        console.warn(`[gemini] ${model} attempt ${attempt}/${maxAttempts} failed [${c.kind}]: ${describe(err)}`);

        if (!c.retry && !c.fallback) {
          // Key or request problem: no other model will fix it.
          throw new GeminiError(c.kind, describe(err), c.status, model, log);
        }
        if (c.kind === "model_not_found") rememberNotFound(model);

        const outOfTime = Date.now() - started > TOTAL_BUDGET_MS;
        if (!c.retry || attempt === maxAttempts || outOfTime) break;

        const delay = backoffMs(attempt, c.retryAfterMs);
        console.warn(`[gemini] retrying ${model} in ${delay}ms`);
        await sleep(delay);
      }
    }
    if (Date.now() - started > TOTAL_BUDGET_MS) {
      log.push("time budget exhausted");
      break;
    }
    if (!isLast) console.warn(`[gemini] falling back from ${model} to ${chain[index + 1]}`);
  }

  // Everything failed: report the most actionable cause seen.
  const kind = KIND_PRIORITY.find((k) => failures.some((f) => f.kind === k)) ?? "unknown";
  const representative = failures.find((f) => f.kind === kind);
  throw new GeminiError(
    kind,
    last ? describe(last.err) : "no models tried",
    representative?.status,
    last?.model,
    log,
  );
}

/** Hebrew, user-facing message for each failure kind. */
export function userFacingError(kind: GeminiErrorKind): string {
  switch (kind) {
    case "missing_key":
      return "לא נשמר מפתח Gemini API. פתחו את ההגדרות (⚙️) והדביקו את המפתח שלכם.";
    case "invalid_key":
      return "מפתח ה-API של Gemini אינו תקין או שאין לו הרשאה. בדקו אותו בהגדרות (⚙️).";
    case "overloaded":
      return "השרתים של Google עמוסים כרגע (ביקוש גבוה) או שהחיבור נכשל. ניסינו כמה פעמים וגם מודלים חלופיים — נסו שוב בעוד דקה.";
    case "rate_limited":
      return "נשלחו יותר מדי בקשות בזמן קצר (מגבלת קצב של התוכנית החינמית). המתינו כדקה ונסו שוב.";
    case "quota_exceeded":
      return "המכסה החינמית של Gemini נוצלה (כנראה המכסה היומית). נסו שוב מחר או הגדירו חיוב בחשבון Google AI Studio.";
    case "model_not_found":
      return "לא נמצא מודל Gemini זמין למפתח שלכם. בדקו את המודל המועדף בהגדרות (⚙️), או השאירו אותו ריק.";
    case "bad_request":
      return "Gemini דחה את הבקשה — ייתכן שהתמונה פגומה, גדולה מדי או בפורמט לא נתמך. נסו תמונה אחרת.";
    case "blocked":
      return "Gemini לא החזיר תשובה עבור הקלט הזה (ייתכן שנחסם על ידי מסנני הבטיחות). נסו תמונה או טקסט אחרים.";
    default:
      return "שגיאה לא צפויה בעיבוד המתכון. נסו שוב.";
  }
}
