"use client";

import { useEffect, useState } from "react";
import ApiKeyForm, { checkKey, HowToGetKey, KeyExplainer, ProviderPicker, StatusLine, type TestStatus } from "@/components/ApiKeyForm";
import Modal from "@/components/Modal";
import { isShareLinkOpen } from "@/components/SharedRecipeImporter";
import { PROVIDERS, type Provider } from "@/lib/ai";
import { isIOS, promptInstall, useInstallState } from "@/lib/install";
import { hasAnyKey, maskKey, saveKey, saveModel, setProvider, useSettings } from "@/lib/settings";
import { useHydrated } from "@/lib/store";
import { closeModal, openModal, useModal } from "@/lib/ui";

const SKIP_KEY = "apiKeyPrompt:skipped";

/** Mounted once in the root layout: settings, install help and the startup API key prompt. */
export default function GlobalModals() {
  const modal = useModal();
  const hydrated = useHydrated();
  const settings = useSettings();
  const anyKey = hasAnyKey(settings);

  // Startup prompt: no key saved for any provider and not skipped in this browser session.
  useEffect(() => {
    if (!hydrated || anyKey) return;
    if (sessionStorage.getItem(SKIP_KEY)) return;
    // Opened from a shared recipe link: let the recipient see the recipe first.
    if (isShareLinkOpen()) return;
    openModal("apiKeyPrompt");
  }, [hydrated, anyKey]);

  if (modal === "settings") return <SettingsModal />;
  if (modal === "installHelp") return <InstallHelpModal />;
  if (modal === "apiKeyPrompt") return <ApiKeyPromptModal />;
  return null;
}

function ApiKeyPromptModal() {
  const settings = useSettings();
  const [provider, setLocalProvider] = useState<Provider>(settings.provider);
  const skip = () => {
    sessionStorage.setItem(SKIP_KEY, "1");
    closeModal();
  };
  return (
    <Modal title="ברוכים הבאים! 👋" onClose={skip}>
      <p className="mb-3 text-lg leading-relaxed text-stone-700">
        כדי לזהות מתכונים מתמונות, מטקסט ומקישורים, האפליקציה משתמשת בבינה מלאכותית. בחרו ספק והדביקו מפתח API אישי.
      </p>
      <div className="space-y-4">
        <ProviderPicker value={provider} onChange={setLocalProvider} />
        <KeyExplainer />
        <HowToGetKey provider={provider} />
        <ApiKeyForm key={provider} provider={provider} submitLabel="בדיקה, שמירה והתחלה" onSaved={() => closeModal()} />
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
  const provider = settings.provider;
  const info = PROVIDERS[provider];
  const key = settings.keys[provider];

  return (
    <Modal title="הגדרות ⚙️" onClose={closeModal}>
      <section className="space-y-3">
        <h3 className="text-lg font-bold">ספק הבינה המלאכותית</h3>
        <ProviderPicker value={provider} onChange={setProvider} />
        <p className="text-sm text-stone-600">
          זיהוי מתכונים ישתמש ב-<strong>{info.name}</strong> ({info.note}). אפשר לשמור מפתחות לכמה ספקים ולעבור ביניהם.
        </p>
        <ProviderKeySection key={provider} provider={provider} savedKey={key} savedModel={settings.models[provider]} />
      </section>

      <details className="mt-5 rounded-xl border border-stone-200 p-3">
        <summary className="cursor-pointer font-semibold">מה ההבדל בין מפתח API למנוי?</summary>
        <div className="mt-2">
          <KeyExplainer />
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

/** Key status, replace/delete, test and model override for one provider. */
function ProviderKeySection({ provider, savedKey, savedModel }: { provider: Provider; savedKey: string; savedModel: string }) {
  const info = PROVIDERS[provider];
  const [model, setModel] = useState(savedModel);
  const [status, setStatus] = useState<TestStatus>({ kind: "idle" });

  async function test() {
    setStatus({ kind: "loading", text: "בודק…" });
    setStatus(await checkKey(provider, savedKey, savedModel));
  }

  return (
    <div className="space-y-3">
      {savedKey ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-stone-100 p-3">
          <span className="font-mono text-sm" dir="ltr">
            {maskKey(savedKey)}
          </span>
          <button
            onClick={() => {
              if (confirm(`למחוק את מפתח ${info.name} מהמכשיר?`)) {
                saveKey(provider, "", false);
                setStatus({ kind: "idle" });
              }
            }}
            className="rounded-lg px-3 py-1.5 text-sm font-semibold text-red-600 hover:bg-red-50"
          >
            מחיקה
          </button>
        </div>
      ) : (
        <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">
          לא נשמר מפתח ל-{info.name} — זיהוי מתכונים לא יעבוד עד שתדביקו מפתח או תבחרו ספק אחר.
        </p>
      )}

      {savedKey && (
        <div>
          <button
            onClick={test}
            disabled={status.kind === "loading"}
            className="w-full rounded-xl border-2 border-stone-300 py-3 font-semibold disabled:opacity-50"
          >
            {status.kind === "loading" ? "בודק…" : "בדיקת המפתח"}
          </button>
          <StatusLine status={status} />
        </div>
      )}

      <ApiKeyForm provider={provider} onSaved={() => setStatus({ kind: "idle" })} />
      {!savedKey && <HowToGetKey provider={provider} />}

      <details className="rounded-xl border border-stone-200 p-3">
        <summary className="cursor-pointer font-semibold">מתקדם: מודל מועדף ל-{info.name}</summary>
        <p className="my-2 text-sm text-stone-600">
          השאירו ריק לשימוש ברשימת ברירת המחדל:{" "}
          <span dir="ltr" className="font-mono text-xs">
            {info.defaultModels.join(" → ")}
          </span>
        </p>
        <div className="flex gap-2">
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={info.defaultModels[0]}
            dir="ltr"
            autoCapitalize="off"
            spellCheck={false}
            className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-2 font-mono focus:border-amber-500 focus:outline-none"
          />
          <button onClick={() => saveModel(provider, model)} className="rounded-xl bg-stone-900 px-4 font-semibold text-white">
            שמירה
          </button>
        </div>
      </details>
    </div>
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
      aria-label="התקן אפליקציה"
      title="התקן אפליקציה"
      className={
        variant === "chip"
          ? "flex h-10 shrink-0 items-center gap-1 rounded-full bg-amber-100 px-3 text-sm font-bold whitespace-nowrap text-amber-900"
          : "w-full rounded-xl bg-emerald-600 py-3 text-lg font-bold text-white"
      }
    >
      <span aria-hidden>📲</span>
      {/* On narrow phones the header chip shows only the icon, to leave room for the timer button. */}
      <span className={variant === "chip" ? "hidden min-[380px]:inline" : undefined}>התקן אפליקציה</span>
    </button>
  );
}
