/**
 * Provider-independent error type plus a retry / model-fallback loop.
 * Self-contained (relative .ts imports only) so it can be unit-tested with `node --test`.
 */

export type AiErrorKind =
  | "missing_key" // no API key saved for the provider
  | "invalid_key" // key rejected / no permission
  | "overloaded" // 5xx / 529 / network: temporary, provider side
  | "rate_limited" // short-term rate limit
  | "quota_exceeded" // quota / credits used up
  | "model_not_found" // model doesn't exist for this key
  | "bad_request" // request rejected (e.g. image too large)
  | "blocked" // refused / empty answer
  | "unknown";

export class AiError extends Error {
  kind: AiErrorKind;
  status?: number;
  model?: string;
  /** Every failure along the way, for logs. */
  attempts: string[];
  constructor(kind: AiErrorKind, message: string, status?: number, model?: string, attempts: string[] = []) {
    super(message);
    this.name = "AiError";
    this.kind = kind;
    this.status = status;
    this.model = model;
    this.attempts = attempts;
  }
}

/** A non-2xx HTTP response, with the body text for classification. */
export class HttpError extends Error {
  status: number;
  body: string;
  retryAfterMs?: number;
  constructor(status: number, body: string, retryAfterMs?: number) {
    super(`HTTP ${status}: ${body.slice(0, 500)}`);
    this.name = "HttpError";
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface Classified {
  kind: AiErrorKind;
  status?: number;
  /** Worth retrying on the same model. */
  retry: boolean;
  /** Worth moving to the next model. */
  fallback: boolean;
  retryAfterMs?: number;
}

/** Throws HttpError for non-2xx responses; returns parsed JSON otherwise. */
export async function fetchJson(url: string, init: RequestInit, timeoutMs = 60_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    if (!res.ok) {
      const ra = Number(res.headers.get("retry-after"));
      throw new HttpError(res.status, text, Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new AiError("unknown", `Invalid JSON from ${url}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Network failures (offline, CORS, DNS, timeout) — treated as temporary. */
export function isNetworkError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "AbortError" || err.name === "TypeError" || /fetch|network|load failed|timeout/i.test(err.message))
  );
}

export function describeError(err: unknown): string {
  if (err instanceof HttpError) return err.message;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface FallbackOptions {
  /** Attempts per model while others remain (default 2); the last model gets `lastModelAttempts` (default 3). */
  attempts?: number;
  lastModelAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Stop starting new attempts after this long (default 90 s). */
  budgetMs?: number;
  log?: (msg: string) => void;
}

const PRIORITY: AiErrorKind[] = [
  "invalid_key", "quota_exceeded", "rate_limited", "overloaded", "bad_request", "model_not_found", "blocked", "unknown",
];

/**
 * Calls `call(model)` for each model in turn, retrying transient errors with exponential
 * backoff and moving to the next model on "not found" / persistent overload.
 * Key and request errors stop immediately (no other model would fix them).
 */
export async function runWithFallback<T>(
  models: string[],
  call: (model: string) => Promise<T>,
  classify: (err: unknown) => Classified,
  opts: FallbackOptions = {},
): Promise<{ result: T; model: string }> {
  const { attempts = 2, lastModelAttempts = 3, baseDelayMs = 800, maxDelayMs = 8000, budgetMs = 90_000 } = opts;
  const log = opts.log ?? ((m: string) => console.warn(m));
  const started = Date.now();
  const trail: string[] = [];
  const failures: { c: Classified; err: unknown; model: string }[] = [];

  for (const [index, model] of models.entries()) {
    const max = index === models.length - 1 ? lastModelAttempts : attempts;
    for (let attempt = 1; attempt <= max; attempt++) {
      try {
        const result = await call(model);
        if (trail.length) log(`[ai] succeeded with ${model} after: ${trail.join(" | ")}`);
        return { result, model };
      } catch (err) {
        const c = err instanceof AiError ? { kind: err.kind, retry: false, fallback: true } : classify(err);
        failures.push({ c, err, model });
        trail.push(`${model}#${attempt} ${c.kind}${c.status ? ` (${c.status})` : ""}`);
        log(`[ai] ${model} attempt ${attempt}/${max} failed [${c.kind}]: ${describeError(err)}`);
        if (!c.retry && !c.fallback) throw new AiError(c.kind, describeError(err), c.status, model, trail);
        if (!c.retry || attempt === max || Date.now() - started > budgetMs) break;
        const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
        await sleep(Math.min(maxDelayMs, Math.max(exp / 2 + Math.random() * (exp / 2), c.retryAfterMs ?? 0)));
      }
    }
    if (Date.now() - started > budgetMs) break;
  }

  const kind = PRIORITY.find((k) => failures.some((f) => f.c.kind === k)) ?? "unknown";
  const rep = failures.find((f) => f.c.kind === kind);
  throw new AiError(kind, rep ? describeError(rep.err) : "no models", rep?.c.status, rep?.model, trail);
}
