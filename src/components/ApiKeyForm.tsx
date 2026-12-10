"use client";

import { useState } from "react";
import { saveSettings, useSettings } from "@/lib/settings";

export const AI_STUDIO_URL = "https://aistudio.google.com/apikey";

export function HowToGetKey() {
  return (
    <div className="rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-950">
      <p className="mb-1 font-semibold">איך משיגים מפתח (בחינם)?</p>
      <ol className="list-inside list-decimal space-y-0.5">
        <li>
          היכנסו ל-
          <a href={AI_STUDIO_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            Google AI Studio
          </a>{" "}
          עם חשבון Google.
        </li>
        <li>לחצו על &quot;Create API key&quot; והעתיקו את המפתח.</li>
        <li>הדביקו אותו כאן.</li>
      </ol>
      <p className="mt-2 text-amber-900/80">המפתח נשמר רק במכשיר הזה ונשלח ישירות ל-Google.</p>
    </div>
  );
}

/** Paste/save field for the Gemini API key. Calls onSaved after a successful save. */
export default function ApiKeyForm({ onSaved, submitLabel = "שמירה" }: { onSaved?: () => void; submitLabel?: string }) {
  const settings = useSettings();
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const key = value.trim();
    if (!key) return setError("הדביקו את המפתח.");
    if (/\s/.test(key) || key.length < 20) return setError("זה לא נראה כמו מפתח API תקין. ודאו שהעתקתם את כולו.");
    saveSettings({ apiKey: key });
    setValue("");
    setError(null);
    onSaved?.();
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-stone-600">
          {settings.apiKey ? "החלפת מפתח" : "מפתח Gemini API"}
        </span>
        <div className="flex gap-2">
          <input
            type={show ? "text" : "password"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="AIza…"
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
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      <button type="submit" className="w-full rounded-xl bg-amber-600 py-3 text-lg font-bold text-white">
        {submitLabel}
      </button>
    </form>
  );
}
