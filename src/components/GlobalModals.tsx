"use client";

import { useEffect, useState } from "react";
import ApiKeyForm, { HowToGetKey } from "@/components/ApiKeyForm";
import Modal from "@/components/Modal";
import { getModelReport, GeminiError, userFacingError } from "@/lib/gemini";
import { isIOS, promptInstall, useInstallState } from "@/lib/install";
import { maskKey, saveSettings, useSettings } from "@/lib/settings";
import { useHydrated } from "@/lib/store";
import { closeModal, openModal, useModal } from "@/lib/ui";

const SKIP_KEY = "apiKeyPrompt:skipped";

/** Mounted once in the root layout: settings, install help and the startup API key prompt. */
export default function GlobalModals() {
  const modal = useModal();
  const hydrated = useHydrated();
  const { apiKey } = useSettings();

  // Startup prompt: no key saved and not skipped in this browser session.
  useEffect(() => {
    if (!hydrated || apiKey) return;
    if (sessionStorage.getItem(SKIP_KEY)) return;
    openModal("apiKeyPrompt");
  }, [hydrated, apiKey]);

  if (modal === "settings") return <SettingsModal />;
  if (modal === "installHelp") return <InstallHelpModal />;
  if (modal === "apiKeyPrompt") return <ApiKeyPromptModal />;
  return null;
}

function ApiKeyPromptModal() {
  const skip = () => {
    sessionStorage.setItem(SKIP_KEY, "1");
    closeModal();
  };
  return (
    <Modal title="ברוכים הבאים! 👋" onClose={skip}>
      <p className="mb-3 text-lg leading-relaxed text-stone-700">
        כדי לזהות מתכונים מתמונות וטקסט, האפליקציה משתמשת ב-Google Gemini עם מפתח API אישי שלכם.
      </p>
      <div className="space-y-4">
        <HowToGetKey />
        <ApiKeyForm submitLabel="שמירה והתחלה" onSaved={closeModal} />
        <button onClick={skip} className="w-full py-2 text-lg font-semibold text-stone-600 underline">
          דלג לעת עתה
        </button>
        <p className="text-center text-sm text-stone-500">אפשר לגלוש במתכונים, בטיימרים וברשימת הקניות גם בלי מפתח.</p>
      </div>
    </Modal>
  );
}

function SettingsModal() {
  const settings = useSettings();
  const installState = useInstallState();
  const [model, setModel] = useState(settings.model);
  const [status, setStatus] = useState<{ kind: "idle" | "loading" | "ok" | "error"; text?: string; chain?: string[] }>({
    kind: "idle",
  });

  async function test() {
    setStatus({ kind: "loading" });
    try {
      const report = await getModelReport({ apiKey: settings.apiKey, model: settings.model }, true);
      setStatus({
        kind: "ok",
        text: report.catalogAvailable
          ? `המפתח תקין ✓ — ${"generateContentModels" in report.catalog ? (report.catalog.generateContentModels?.length ?? 0) : 0} מודלים זמינים.`
          : "המפתח תקין ✓ (לא ניתן היה לקבל את רשימת המודלים, ייעשה שימוש ברשימת ברירת המחדל).",
        chain: report.chain,
      });
    } catch (err) {
      setStatus({
        kind: "error",
        text: err instanceof GeminiError ? userFacingError(err.kind) : "הבדיקה נכשלה. ודאו שיש חיבור לאינטרנט.",
      });
    }
  }

  return (
    <Modal title="הגדרות ⚙️" onClose={closeModal}>
      <section className="space-y-3">
        <h3 className="text-lg font-bold">מפתח Gemini API</h3>
        {settings.apiKey ? (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-stone-100 p-3">
            <span className="font-mono text-sm" dir="ltr">
              {maskKey(settings.apiKey)}
            </span>
            <button
              onClick={() => {
                if (confirm("למחוק את מפתח ה-API מהמכשיר?")) {
                  saveSettings({ apiKey: "" });
                  setStatus({ kind: "idle" });
                }
              }}
              className="rounded-lg px-3 py-1.5 text-sm font-semibold text-red-600 hover:bg-red-50"
            >
              מחיקה
            </button>
          </div>
        ) : (
          <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">לא נשמר מפתח — זיהוי מתכונים לא יעבוד.</p>
        )}
        <ApiKeyForm onSaved={() => setStatus({ kind: "idle" })} />
        {!settings.apiKey && <HowToGetKey />}

        {settings.apiKey && (
          <div>
            <button
              onClick={test}
              disabled={status.kind === "loading"}
              className="w-full rounded-xl border-2 border-stone-300 py-3 font-semibold disabled:opacity-50"
            >
              {status.kind === "loading" ? "בודק…" : "בדיקת המפתח והמודלים"}
            </button>
            {status.text && (
              <p
                role="status"
                className={`mt-2 rounded-xl p-3 text-sm ${status.kind === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}
              >
                {status.text}
                {status.chain && (
                  <span className="mt-1 block text-xs text-stone-600" dir="ltr">
                    {status.chain.join(" → ")}
                  </span>
                )}
              </p>
            )}
          </div>
        )}
      </section>

      <details className="mt-5 rounded-xl border border-stone-200 p-3">
        <summary className="cursor-pointer font-semibold">מתקדם: מודל מועדף</summary>
        <p className="my-2 text-sm text-stone-600">
          השאירו ריק לשימוש ברשימת ברירת המחדל (gemini-3.8-flash ← gemini-4-hydrogen ← gemini-2.5-flash ← …).
        </p>
        <div className="flex gap-2">
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="gemini-2.5-flash"
            dir="ltr"
            autoCapitalize="off"
            spellCheck={false}
            className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-2 font-mono focus:border-amber-500 focus:outline-none"
          />
          <button
            onClick={() => saveSettings({ model: model.trim() })}
            className="rounded-xl bg-stone-900 px-4 font-semibold text-white"
          >
            שמירה
          </button>
        </div>
      </details>

      {installState !== "installed" && installState !== "unknown" && (
        <section className="mt-5">
          <InstallButton variant="block" />
        </section>
      )}
    </Modal>
  );
}

function InstallHelpModal() {
  const ios = isIOS();
  return (
    <Modal title="התקנת האפליקציה" onClose={closeModal}>
      {ios ? (
        <ol className="space-y-4 text-lg leading-relaxed">
          <li className="flex gap-3">
            <Num n={1} />
            <span>
              פתחו את האתר ב-<strong>Safari</strong>.
            </span>
          </li>
          <li className="flex gap-3">
            <Num n={2} />
            <span>
              הקישו על כפתור <strong>השיתוף</strong>{" "}
              <ShareIcon /> בתחתית המסך (או בראש המסך באייפד).
            </span>
          </li>
          <li className="flex gap-3">
            <Num n={3} />
            <span>
              גללו ובחרו <strong>&quot;הוסף למסך הבית&quot;</strong> ➕.
            </span>
          </li>
          <li className="flex gap-3">
            <Num n={4} />
            <span>
              הקישו <strong>&quot;הוסף&quot;</strong> — האפליקציה תופיע במסך הבית ותעבוד גם בלי אינטרנט.
            </span>
          </li>
        </ol>
      ) : (
        <ol className="space-y-4 text-lg leading-relaxed">
          <li className="flex gap-3">
            <Num n={1} />
            <span>
              פתחו את תפריט הדפדפן (<strong>⋮</strong> או <strong>⋯</strong>).
            </span>
          </li>
          <li className="flex gap-3">
            <Num n={2} />
            <span>
              בחרו <strong>&quot;התקן אפליקציה&quot;</strong> או <strong>&quot;הוסף למסך הבית&quot;</strong>.
            </span>
          </li>
          <li className="flex gap-3">
            <Num n={3} />
            <span>אם האפשרות לא מופיעה, נסו לפתוח את האתר ב-Chrome.</span>
          </li>
        </ol>
      )}
      <button onClick={closeModal} className="mt-6 w-full rounded-xl bg-amber-600 py-3 text-lg font-bold text-white">
        הבנתי
      </button>
    </Modal>
  );
}

function Num({ n }: { n: number }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 font-bold text-amber-800">
      {n}
    </span>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" className="inline h-6 w-6 align-text-bottom text-sky-600" fill="none" stroke="currentColor" strokeWidth="2" aria-label="שיתוף">
      <path d="M12 15V3m0 0L8 7m4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2" strokeLinecap="round" />
    </svg>
  );
}

/** "התקן אפליקציה": native prompt where available, otherwise the instructions modal. Hidden once installed. */
export function InstallButton({ variant = "chip" }: { variant?: "chip" | "block" }) {
  const state = useInstallState();
  if (state === "installed" || state === "unknown") return null;
  const onClick = async () => {
    if (state === "prompt") {
      await promptInstall();
    } else {
      openModal("installHelp");
    }
  };
  return (
    <button
      onClick={onClick}
      className={
        variant === "chip"
          ? "flex h-10 items-center gap-1 rounded-full bg-amber-100 px-3 text-sm font-bold text-amber-900"
          : "w-full rounded-xl bg-emerald-600 py-3 text-lg font-bold text-white"
      }
    >
      <span aria-hidden>📲</span> התקן אפליקציה
    </button>
  );
}
