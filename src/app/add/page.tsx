"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import RecipeEditor from "@/components/RecipeEditor";
import { addRecipe } from "@/lib/recipes";
import { fileToCompressedBase64 } from "@/lib/image";
import { parseRecipe } from "@/lib/parseRecipe";
import { useSettings } from "@/lib/settings";
import { useHydrated } from "@/lib/store";
import type { ParsedRecipe, Recipe } from "@/lib/types";
import { openModal } from "@/lib/ui";

type Mode = "image" | "text";

export default function AddRecipePage() {
  const router = useRouter();
  const settings = useSettings();
  const hydrated = useHydrated();
  const [mode, setMode] = useState<Mode>("image");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ recipe: ParsedRecipe; source: Recipe["source"] } | null>(null);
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

  async function loadTxt(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    setText(await f.text());
    setError(null);
  }

  async function parse() {
    setError(null);
    if (!settings.apiKey) {
      openModal("settings");
      return;
    }
    setLoading(true);
    try {
      const input =
        mode === "image"
          ? { images: await Promise.all(files.map((f) => fileToCompressedBase64(f))) }
          : { text };
      const recipe = await parseRecipe(settings, input);
      setDraft({ recipe, source: mode });
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה לא צפויה.");
    } finally {
      setLoading(false);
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
            const saved = addRecipe(r, draft.source);
            router.push(`/recipe/?id=${encodeURIComponent(saved.id)}`);
          }}
        />
      </div>
    );
  }

  const canParse = mode === "image" ? files.length > 0 : text.trim().length > 0;

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">הוספת מתכון</h1>

      {hydrated && !settings.apiKey && (
        <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <p className="mb-2 font-semibold text-amber-950">כדי לזהות מתכונים אוטומטית צריך מפתח Gemini API (חינמי).</p>
          <button onClick={() => openModal("settings")} className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white">
            ⚙️ הוספת מפתח
          </button>
          <span className="ms-3 text-sm text-amber-900">או הקלידו מתכון ידנית למטה.</span>
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 rounded-xl bg-stone-200 p-1" role="tablist">
        {(["image", "text"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`rounded-lg py-3 text-lg font-semibold ${mode === m ? "bg-white shadow" : "text-stone-600"}`}
          >
            {m === "image" ? "📷 תמונה" : "📝 טקסט"}
          </button>
        ))}
      </div>

      {mode === "image" ? (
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
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 font-medium text-red-700">
          {error}
        </p>
      )}

      <button
        onClick={parse}
        disabled={!canParse || loading}
        className="mt-6 w-full rounded-xl bg-amber-600 py-4 text-xl font-bold text-white shadow-lg disabled:opacity-40"
      >
        {loading ? "מעבד את המתכון… (עשוי לקחת עד דקה)" : "✨ זיהוי מתכון"}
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
