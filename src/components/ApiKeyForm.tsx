"use client";

import { useState } from "react";
import { AiError, PROVIDERS, testProvider, userFacingError, type Provider } from "@/lib/ai";
import { PROVIDER_ORDER } from "@/lib/providers/meta";
import { saveKey, setProvider, useSettings } from "@/lib/settings";

/** Explains that an API key is not the same as a chat subscription. */
export function KeyExplainer() {
  return (
    <div className="rounded-xl bg-sky-50 p-3 text-sm leading-relaxed text-sky-950">
      <p className="font-semibold">צריך מפתח API — לא מנוי לצ׳אט</p>
      <p className="mt-1">
        מנוי ל-<bdi>Claude Pro</bdi>, ל-<bdi>ChatGPT Plus</bdi> או ל-<bdi>Gemini Advanced</bdi> <strong>אינו</strong> כולל גישה לאפליקציות אחרות. האפליקציה פונה
        ישירות לשירות עם <strong>מפתח API</strong> אישי, שנוצר בפורטל המפתחים של הספק (בתשלום לפי שימוש; ל-Gemini יש גם מסלול
        חינמי). זיהוי מתכון עולה בדרך כלל אגורות בודדות.
      </p>
      <p className="mt-1 text-sky-900/80">המפתח נשמר רק במכשיר הזה ונשלח ישירות לספק שבחרתם — לא לשום שרת אחר.</p>
    </div>
  );
}

const STEPS: Record<Provider, string[]> = {
  claude: [
    "היכנסו ל-Anthropic Console והתחברו (או צרו חשבון).",
    "בעמוד Billing הוסיפו קרדיט (אפשר סכום קטן, למשל 5$).",
    "בעמוד API Keys לחצו \"Create Key\" והעתיקו את המפתח (מתחיל ב-sk-ant-).",
    "הדביקו אותו כאן.",
  ],
  gemini: [
    "היכנסו ל-Google AI Studio עם חשבון Google.",
    "לחצו \"Create API key\" והעתיקו את המפתח (מתחיל ב-AIza).",
    "הדביקו אותו כאן. יש מסלול חינמי עם מגבלת שימוש.",
  ],
  openai: [
    "היכנסו ל-OpenAI Platform והתחברו.",
    "בעמוד Billing הוסיפו קרדיט — מנוי ChatGPT Plus אינו מספיק.",
    "בעמוד API keys לחצו \"Create new secret key\" והעתיקו אותו (מתחיל ב-sk-).",
    "הדביקו אותו כאן.",
  ],
};

export function HowToGetKey({ provider }: { provider: Provider }) {
  const info = PROVIDERS[provider];
  return (
    <div className="rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-950">
      <p className="mb-1 font-semibold">איך משיגים מפתח {info.name}?</p>
      <ol className="list-inside list-decimal space-y-0.5">
        {STEPS[provider].map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <a
        href={info.keyUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white"
      >
        פתיחת {info.keySite} ↗
      </a>
    </div>
  );
}

/** Provider cards: picking one makes it the active provider. */
export function ProviderPicker({ value, onChange }: { value: Provider; onChange: (p: Provider) => void }) {
  const settings = useSettings();
  return (
    <div role="radiogroup" aria-label="ספק בינה מלאכותית" className="grid grid-cols-3 gap-2">
      {PROVIDER_ORDER.map((p) => {
        const info = PROVIDERS[p];
        const selected = p === value;
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(p)}
            className={`relative rounded-xl border-2 p-2 text-center transition ${
              selected ? "border-amber-600 bg-amber-50" : "border-stone-200 bg-white"
            }`}
          >
            {p === "gemini" && (
              <span
                title="ל-Google AI Studio יש מסלול API חינמי"
                className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-emerald-600 px-2 text-[11px] font-bold whitespace-nowrap text-white"
              >
                חינם
              </span>
            )}
            <span className="block text-base font-extrabold">{info.name}</span>
            <span className="block text-xs text-stone-500">{info.company}</span>
            <span className={`mt-1 block text-xs font-semibold ${settings.keys[p] ? "text-emerald-700" : "text-stone-400"}`}>
              {settings.keys[p] ? "✓ מפתח שמור" : "אין מפתח"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export type TestStatus = { kind: "idle" | "loading" | "ok" | "warn" | "error"; text?: string; chain?: string[] };

/** Runs a key check and turns the outcome into a status line. */
export async function checkKey(provider: Provider, key: string, model?: string): Promise<TestStatus> {
  try {
    const res = await testProvider(provider, key, model);
    return {
      kind: "ok",
      text: `המפתח של ${PROVIDERS[provider].name} תקין ✓${res.available ? ` — ${res.available} מודלים זמינים.` : ""}`,
      chain: res.chain,
    };
  } catch (err) {
    const kind = err instanceof AiError ? err.kind : "unknown";
    if (kind === "invalid_key" || kind === "missing_key" || kind === "quota_exceeded") {
      return { kind: "error", text: userFacingError(kind, provider) };
    }
    return { kind: "warn", text: `לא הצלחנו לבדוק את המפתח כרגע (${navigator.onLine ? "שגיאת רשת או עומס" : "אין חיבור"}).` };
  }
}

export function StatusLine({ status }: { status: TestStatus }) {
  if (!status.text) return null;
  const color =
    status.kind === "ok"
      ? "bg-emerald-50 text-emerald-800"
      : status.kind === "warn"
        ? "bg-amber-50 text-amber-900"
        : status.kind === "loading"
          ? "bg-stone-100 text-stone-600"
          : "bg-red-50 text-red-700";
  return (
    <p role="status" className={`mt-2 rounded-xl p-3 text-sm ${color}`}>
      {status.text}
      {status.chain && status.chain.length > 0 && (
        <span className="mt-1 block text-xs text-stone-600" dir="ltr">
          {status.chain.join(" → ")}
        </span>
      )}
    </p>
  );
}

/**
 * Paste field for one provider's key. On submit the key is checked (no tokens spent) and saved;
 * a key the provider rejects is not saved. Saving makes the provider active.
 */
export default function ApiKeyForm({
  provider,
  onSaved,
  submitLabel = "בדיקה ושמירה",
}: {
  provider: Provider;
  onSaved?: (status: TestStatus) => void;
  submitLabel?: string;
}) {
  const settings = useSettings();
  const info = PROVIDERS[provider];
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<TestStatus>({ kind: "idle" });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const key = value.trim();
    if (!key) return setStatus({ kind: "error", text: "הדביקו את המפתח." });
    if (/\s/.test(key) || key.length < 20) {
      return setStatus({ kind: "error", text: "זה לא נראה כמו מפתח API תקין. ודאו שהעתקתם את כולו." });
    }
    if (provider === "claude" && !key.startsWith("sk-ant-")) {
      return setStatus({ kind: "error", text: "מפתח של Anthropic מתחיל ב-sk-ant-. ודאו שהעתקתם מפתח API מה-Console." });
    }
    setStatus({ kind: "loading", text: "בודק את המפתח…" });
    const result = await checkKey(provider, key, settings.models[provider]);
    if (result.kind === "error") return setStatus(result);
    saveKey(provider, key);
    setProvider(provider);
    setValue("");
    setStatus(result.kind === "warn" ? { ...result, text: `${result.text} המפתח נשמר בכל זאת.` } : result);
    onSaved?.(result);
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-stone-600">
          {settings.keys[provider] ? `החלפת מפתח ${info.name}` : `מפתח API של ${info.name}`}
        </span>
        <div className="flex gap-2">
          <input
            type={show ? "text" : "password"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={info.placeholder}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            dir="ltr"
            className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-3 font-mono text-base focus:border-amber-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="rounded-xl bg-stone-100 px-3 text-sm font-semibold"
            aria-label={show ? "הסתרת המפתח" : "הצגת המפתח"}
          >
            {show ? "הסתר" : "הצג"}
          </button>
        </div>
      </label>
      <StatusLine status={status} />
      <button
        type="submit"
        disabled={status.kind === "loading"}
        className="w-full rounded-xl bg-amber-600 py-3 text-lg font-bold text-white disabled:opacity-60"
      >
        {status.kind === "loading" ? "בודק…" : submitLabel}
      </button>
    </form>
  );
}
