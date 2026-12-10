"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import RecipeEditor from "@/components/RecipeEditor";
import { addRecipe } from "@/lib/recipes";
import { fileToCompressedBase64 } from "@/lib/image";
import { PROVIDERS } from "@/lib/ai";
import { parseRecipe } from "@/lib/parseRecipe";
import { useSettings } from "@/lib/settings";
import { fetchRecipePage, normalizeUrl, UrlImportError } from "@/lib/urlImport";
import { useHydrated } from "@/lib/store";
import type { ParsedRecipe, Recipe } from "@/lib/types";
import { openModal } from "@/lib/ui";

type Mode = "image" | "text" | "url";

const TABS: { mode: Mode; label: string }[] = [
  { mode: "image", label: "📷 תמונה" },
  { mode: "text", label: "📝 טקסט" },
  { mode: "url", label: "🔗 קישור" },
];

export default function AddRecipePage() {
  const router = useRouter();
  const settings = useSettings();
  const hydrated = useHydrated();
  const [mode, setMode] = useState<Mode>("image");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ recipe: ParsedRecipe; source: Recipe["source"]; sourceUrl?: string } | null>(null);
  const loading = stage !== null;
  const provider = PROVIDERS[settings.provider];
  const apiKey = settings.keys[settings.provider];
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const txtRef = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const imgs = [...list].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    const next = [...files, ...imgs].slice(0, 4);
    previews.forEach((p) => URL.revokeObjectURL(p));
    setFiles(next);
    setPreviews(next.map((f) => URL.createObjectURL(f)));
    setError(null);
  }

  function removeFile(i: number) {
    URL.revokeObjectURL(previews[i]);
    setFiles((f) => f.filter((_, idx) => idx !== i));
    setPreviews((p) => p.filter((_, idx) => idx !== i));
  }

  async function pasteUrl() {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) setUrl(clip.trim());
      setError(null);
    } catch {
      setError("לא ניתן לקרוא מהלוח. הדביקו את הקישור ידנית (לחיצה ארוכה ← הדבק).");
    }
  }

  async function loadTxt(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    setText(await f.text());
    setError(null);
  }

  async function parse() {
    setError(null);
    if (!apiKey) {
      openModal("settings");
      return;
    }
    const recognizing = `מזהה את המתכון עם ${provider.name}… (עשוי לקחת עד דקה)`;
    try {
      if (mode === "url") {
        setStage("מוריד את הדף…");
        const page = await fetchRecipePage(url, (s) =>
          setStage(s === "jina" ? "מוריד את הדף…" : "הדרך הראשונה לא הצליחה, מנסה דרך חלופית…"),
        );
        setStage(page.structured ? `נמצא מתכון בדף! מתרגם ומסדר עם ${provider.name}…` : recognizing);
        const recipe = await parseRecipe(settings, { text: page.text, pageUrl: page.url });
        setDraft({ recipe, source: "url", sourceUrl: page.url });
      } else {
        setStage(mode === "image" ? "מכין את התמונות…" : recognizing);
        const input =
          mode === "image" ? { images: await Promise.all(files.map((f) => fileToCompressedBase64(f))) } : { text };
        setStage(recognizing);
        const recipe = await parseRecipe(settings, input);
        setDraft({ recipe, source: mode });
      }
    } catch (e) {
      if (!(e instanceof UrlImportError)) console.error(e);
      setError(e instanceof Error ? e.message : "שגיאה לא צפויה.");
    } finally {
      setStage(null);
    }
  }

  if (draft) {
    return (
      <div>
        <h1 className="mb-1 text-2xl font-bold">בדיקת המתכון</h1>
        <p className="mb-4 text-stone-600">בדקו שהכול זוהה נכון, תקנו במידת הצורך ושמרו.</p>
        <RecipeEditor
          initial={draft.recipe}
          submitLabel="שמירה לספר המתכונים"
          onCancel={() => setDraft(null)}
          onSubmit={(r) => {
            const saved = addRecipe(r, draft.source, draft.sourceUrl);
            router.push(`/recipe/?id=${encodeURIComponent(saved.id)}`);
          }}
        />
      </div>
    );
  }

  const canParse =
    mode === "image" ? files.length > 0 : mode === "text" ? text.trim().length > 0 : normalizeUrl(url) !== null;

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">הוספת מתכון</h1>

      {hydrated && !apiKey && (
        <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <p className="mb-2 font-semibold text-amber-950">
            כדי לזהות מתכונים אוטומטית צריך מפתח API של {provider.name} (או של ספק אחר — Claude, ‏Gemini או OpenAI).
          </p>
          <button onClick={() => openModal("settings")} className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white">
            ⚙️ הוספת מפתח
          </button>
          <span className="ms-3 text-sm text-amber-900">או הקלידו מתכון ידנית למטה.</span>
        </div>
      )}

      <div className="mb-4 grid grid-cols-3 rounded-xl bg-stone-200 p-1" role="tablist">
        {TABS.map(({ mode: m, label }) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            disabled={loading}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={`rounded-lg py-3 text-lg font-semibold ${mode === m ? "bg-white shadow" : "text-stone-600"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "url" ? (
        <section className="space-y-3">
          <label className="block">
            <span className="mb-1 block font-semibold text-stone-700">ייבוא מקישור</span>
            <div className="flex gap-2">
              <input
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canParse && !loading) void parse();
                }}
                placeholder="https://…"
                dir="ltr"
                autoCapitalize="off"
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-3 text-base focus:border-amber-500 focus:outline-none"
              />
              <button type="button" onClick={pasteUrl} className="rounded-xl bg-stone-200 px-3 font-semibold">
                📋 הדבקה
              </button>
            </div>
          </label>
          {url.trim() && !normalizeUrl(url) && (
            <p className="text-sm font-medium text-red-700">זה לא נראה כמו קישור תקין.</p>
          )}
          <p className="text-sm leading-relaxed text-stone-500">
            הדביקו קישור לדף מתכון מכל אתר — גם באנגלית. המתכון יתורגם לעברית. הדף מורד דרך שירות קריאה ציבורי (Jina Reader,
            ואם הוא נכשל — AllOrigins), כך שאתרים שדורשים התחברות לא ייתמכו.
          </p>
        </section>
      ) : mode === "image" ? (
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => cameraRef.current?.click()}
              className="flex flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50 py-6 text-lg font-semibold text-amber-800"
            >
              <span className="text-3xl" aria-hidden>📷</span>
              צילום
            </button>
            <button
              onClick={() => galleryRef.current?.click()}
              className="flex flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-stone-300 bg-white py-6 text-lg font-semibold text-stone-700"
            >
              <span className="text-3xl" aria-hidden>🖼️</span>
              מהגלריה
            </button>
          </div>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={galleryRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <p className="text-sm text-stone-500">אפשר לצרף עד 4 תמונות (למשל מתכון שנמשך על שני עמודים).</p>
          {previews.length > 0 && (
            <ul className="grid grid-cols-2 gap-3">
              {previews.map((src, i) => (
                <li key={src} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
                  <img src={src} alt={`תמונה ${i + 1}`} className="aspect-[3/4] w-full rounded-xl object-cover" />
                  <button
                    onClick={() => removeFile(i)}
                    className="absolute top-2 left-2 h-9 w-9 rounded-full bg-black/60 text-white"
                    aria-label="הסרת תמונה"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={12}
            placeholder="הדביקו כאן את המתכון…"
            className="w-full rounded-xl border border-stone-300 bg-white p-3 text-lg focus:border-amber-500 focus:outline-none"
          />
          <button onClick={() => txtRef.current?.click()} className="font-semibold text-amber-700">
            📄 העלאת קובץ ‎.txt
          </button>
          <input
            ref={txtRef}
            type="file"
            accept=".txt,text/plain"
            hidden
            onChange={(e) => {
              void loadTxt(e.target.files);
              e.target.value = "";
            }}
          />
        </section>
      )}

      {error && (
        <div role="alert" className="mt-4 rounded-xl bg-red-50 p-3 font-medium text-red-700">
          <p>{error}</p>
          {mode === "url" && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button onClick={() => setMode("text")} className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-stone-800 shadow-sm">
                📝 הדבקת טקסט
              </button>
              <button onClick={() => setMode("image")} className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-stone-800 shadow-sm">
                📷 העלאת צילום מסך
              </button>
            </div>
          )}
        </div>
      )}

      <button
        onClick={parse}
        disabled={!canParse || loading}
        aria-live="polite"
        className="mt-6 w-full rounded-xl bg-amber-600 py-4 text-xl font-bold text-white shadow-lg disabled:opacity-40"
      >
        {loading ? stage : mode === "url" ? "🔗 ייבוא המתכון" : "✨ זיהוי מתכון"}
      </button>

      <button
        onClick={() => setDraft({ recipe: { title: "", ingredients: [], steps: [] }, source: "manual" })}
        className="mt-3 w-full py-2 text-stone-600 underline"
      >
        או הקלדה ידנית
      </button>
    </div>
  );
}
