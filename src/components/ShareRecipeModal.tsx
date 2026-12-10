"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { buildShareUrl, encodeRecipes, shareMessage, whatsAppUrl } from "@/lib/share";
import type { Recipe } from "@/lib/types";
import { BASE_PATH } from "@/lib/ui";

/** Absolute URL of the app's home page, e.g. "https://me.github.io/Recipes/". */
function appRoot(): string {
  return `${window.location.origin}${BASE_PATH}/`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / non-secure contexts: copy through a hidden textarea.
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/**
 * "שיתוף מתכון": builds a link that carries the recipe(s) and offers WhatsApp,
 * copy link and the native share sheet. No server involved.
 */
export default function ShareRecipeModal({ recipes, onClose }: { recipes: Recipe[]; onClose: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const copiedTimer = useRef<number | undefined>(undefined);
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    let cancelled = false;
    encodeRecipes(
      recipes.map((r) => ({
        title: r.title,
        ingredients: r.ingredients,
        steps: r.steps,
        ...(r.sourceUrl ? { sourceUrl: r.sourceUrl } : {}),
      })),
    )
      .then((payload) => !cancelled && setLink(buildShareUrl(appRoot(), payload)))
      .catch((err) => {
        console.error("[share] could not encode", err);
        if (!cancelled) setError("לא הצלחנו ליצור קישור לשיתוף.");
      });
    return () => {
      cancelled = true;
      window.clearTimeout(copiedTimer.current);
    };
  }, [recipes]);

  const message = link ? shareMessage(recipes, link) : "";
  const title = recipes.length === 1 ? `שיתוף: ${recipes[0].title}` : `שיתוף ${recipes.length} מתכונים`;

  async function copy() {
    if (!link) return;
    const ok = await copyText(link);
    setCopied(ok ? "ok" : "fail");
    window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(null), 2500);
  }

  async function nativeShare() {
    if (!link) return;
    try {
      await navigator.share({ title: recipes.length === 1 ? recipes[0].title : "מתכונים", text: message.replace(link, "").trim(), url: link });
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") console.warn("[share] native share failed", err);
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-4 leading-relaxed text-stone-600">
        {recipes.length === 1 ? "המתכון נשמר" : "המתכונים נשמרים"} בתוך הקישור עצמו. מי שיפתח אותו יוכל להוסיף{" "}
        {recipes.length === 1 ? "אותו" : "אותם"} לספר המתכונים שלו — בלי הרשמה ובלי שרת.
      </p>

      {recipes.length > 1 && (
        <ul className="mb-4 space-y-1 rounded-xl bg-stone-100 p-3 text-sm">
          {recipes.map((r) => (
            <li key={r.id} className="truncate">
              • {r.title}
            </li>
          ))}
        </ul>
      )}

      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 font-medium text-red-700">
          {error}
        </p>
      ) : (
        <div className="space-y-3">
          <a
            href={link ? whatsAppUrl(message) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!link}
            className={`flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] py-4 text-lg font-bold text-white ${
              link ? "" : "pointer-events-none opacity-50"
            }`}
          >
            <WhatsAppIcon /> שתף בווטסאפ
          </a>
          <button
            onClick={copy}
            disabled={!link}
            className="w-full rounded-xl border-2 border-stone-300 bg-white py-3 text-lg font-bold disabled:opacity-50"
          >
            {copied === "ok" ? "✓ הקישור הועתק!" : "🔗 העתק קישור"}
          </button>
          {canNativeShare && (
            <button
              onClick={nativeShare}
              disabled={!link}
              className="w-full rounded-xl bg-stone-900 py-3 text-lg font-bold text-white disabled:opacity-50"
            >
              📤 שיתוף באפליקציה אחרת…
            </button>
          )}
          <p role="status" aria-live="polite" className="min-h-5 text-center text-sm font-medium">
            {copied === "ok" && <span className="text-emerald-700">הקישור הועתק ללוח — אפשר להדביק אותו בכל צ׳אט.</span>}
            {copied === "fail" && <span className="text-red-700">לא הצלחנו להעתיק. סמנו את הקישור למטה והעתיקו ידנית.</span>}
            {!link && !error && <span className="text-stone-500">יוצר קישור…</span>}
          </p>
          {link && (
            <input
              readOnly
              value={link}
              dir="ltr"
              aria-label="קישור לשיתוף"
              onFocus={(e) => e.currentTarget.select()}
              className="w-full truncate rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 font-mono text-xs text-stone-500"
            />
          )}
        </div>
      )}
    </Modal>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2Zm5.8 14.03c-.24.68-1.42 1.3-1.95 1.34-.5.05-.97.23-3.27-.68-2.77-1.09-4.52-3.93-4.66-4.11-.13-.18-1.11-1.48-1.11-2.82 0-1.34.7-2 .95-2.27.25-.27.54-.34.72-.34h.52c.17 0 .39-.06.61.47.23.54.77 1.88.84 2.01.07.14.11.3.02.48-.09.18-.14.3-.27.46-.14.16-.29.36-.41.48-.14.14-.28.28-.12.55.16.27.71 1.17 1.52 1.89 1.05.93 1.93 1.22 2.2 1.36.27.14.43.11.59-.07.16-.18.68-.79.86-1.07.18-.27.36-.23.61-.14.25.09 1.59.75 1.86.89.27.14.45.2.52.32.07.11.07.66-.17 1.34Z" />
    </svg>
  );
}
