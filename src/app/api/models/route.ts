import { connection } from "next/server";
import { GeminiError, getModelReport } from "@/lib/gemini";

/**
 * Diagnostics: which Gemini models this API key can use for generateContent,
 * and the exact fallback chain /api/parse-recipe will try.
 *   GET /api/models            (cached catalog, refreshed hourly)
 *   GET /api/models?refresh=1  (re-list now)
 * Available in development only, unless ENABLE_MODELS_DIAGNOSTICS=1.
 */
export async function GET(request: Request) {
  await connection(); // always run at request time, never prerendered

  if (process.env.NODE_ENV === "production" && process.env.ENABLE_MODELS_DIAGNOSTICS !== "1") {
    return Response.json({ ok: false, error: "Not available in production." }, { status: 404 });
  }

  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  try {
    return Response.json({ ok: true, ...(await getModelReport(refresh)) });
  } catch (err) {
    const kind = err instanceof GeminiError ? err.kind : "unknown";
    console.error("[api/models] failed", err);
    return Response.json({ ok: false, kind, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
