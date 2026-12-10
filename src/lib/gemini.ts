/**
 * Server-only Gemini helper: retries transient failures with exponential
 * backoff and falls back through a list of models. Never import from client code.
 */
import { ApiError, GoogleGenAI, type GenerateContentParameters } from "@google/genai";

const PRIMARY_MODEL = "gemini-3.8-flash";
const FALLBACK_MODELS = ["gemini-4-hydrogen", "gemini-3.8-flash-lite"];

const ATTEMPTS_PER_MODEL = 3;
const BASE_DELAY_MS = 800;
const MAX_DELAY_MS = 8_000;
const REQUEST_TIMEOUT_MS = 60_000;
/** Stop starting new attempts after this long, so the client isn't left hanging. */
const TOTAL_BUDGET_MS = 90_000;

/** Order: GEMINI_MODEL (if set) → gemini-3.8-flash → fallbacks, without duplicates. */
export function modelCandidates(): string[] {
  const env = process.env.GEMINI_MODEL?.trim();
  return [...new Set([env, PRIMARY_MODEL, ...FALLBACK_MODELS].filter((m): m is string => Boolean(m)))];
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
  request: Omit<GenerateContentParameters, "model">,
): Promise<{ text: string; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new GeminiError("missing_key", "GEMINI_API_KEY is not set");

  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: REQUEST_TIMEOUT_MS } });
  const started = Date.now();
  const log: string[] = [];
  const failures: Classified[] = [];
  let last: { c: Classified; model: string; err: unknown } | null = null;

  for (const model of modelCandidates()) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_MODEL; attempt++) {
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
        console.warn(`[gemini] ${model} attempt ${attempt}/${ATTEMPTS_PER_MODEL} failed [${c.kind}]: ${describe(err)}`);

        if (!c.retry && !c.fallback) {
          // Key or request problem: no other model will fix it.
          throw new GeminiError(c.kind, describe(err), c.status, model, log);
        }
        const outOfTime = Date.now() - started > TOTAL_BUDGET_MS;
        if (!c.retry || attempt === ATTEMPTS_PER_MODEL || outOfTime) break;

        const delay = backoffMs(attempt, c.retryAfterMs);
        console.warn(`[gemini] retrying ${model} in ${delay}ms`);
        await sleep(delay);
      }
    }
    if (Date.now() - started > TOTAL_BUDGET_MS) {
      log.push("time budget exhausted");
      break;
    }
    console.warn(`[gemini] falling back from ${model}`);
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

/** Hebrew, user-facing message + HTTP status for each failure kind. */
export function userFacingError(kind: GeminiErrorKind): { message: string; status: number } {
  switch (kind) {
    case "missing_key":
      return { status: 500, message: "מפתח GEMINI_API_KEY לא הוגדר בשרת. הוסיפו אותו לקובץ ‎.env.local והפעילו מחדש את השרת." };
    case "invalid_key":
      return { status: 500, message: "מפתח ה-API של Gemini אינו תקין או שאין לו הרשאה. בדקו את GEMINI_API_KEY בקובץ ‎.env.local." };
    case "overloaded":
      return { status: 503, message: "השרתים של Google עמוסים כרגע (ביקוש גבוה). ניסינו כמה פעמים וגם מודלים חלופיים — נסו שוב בעוד דקה." };
    case "rate_limited":
      return { status: 429, message: "נשלחו יותר מדי בקשות בזמן קצר (מגבלת קצב של התוכנית החינמית). המתינו כדקה ונסו שוב." };
    case "quota_exceeded":
      return { status: 429, message: "המכסה החינמית של Gemini נוצלה (כנראה המכסה היומית). נסו שוב מחר או הגדירו חיוב בחשבון Google AI Studio." };
    case "model_not_found":
      return { status: 502, message: "אף אחד ממודלי Gemini שהוגדרו לא נמצא או אינו זמין לחשבון שלכם. בדקו את GEMINI_MODEL בקובץ ‎.env.local." };
    case "bad_request":
      return { status: 400, message: "Gemini דחה את הבקשה — ייתכן שהתמונה פגומה, גדולה מדי או בפורמט לא נתמך. נסו תמונה אחרת." };
    case "blocked":
      return { status: 422, message: "Gemini לא החזיר תשובה עבור הקלט הזה (ייתכן שנחסם על ידי מסנני הבטיחות). נסו תמונה או טקסט אחרים." };
    default:
      return { status: 500, message: "שגיאה לא צפויה בעיבוד המתכון. נסו שוב." };
  }
}
