"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import ShareRecipeModal from "@/components/ShareRecipeModal";
import { countTimedSteps } from "@/components/StepTimers";
import { useRecipes } from "@/lib/recipes";
import { useHydrated } from "@/lib/store";
import type { Recipe } from "@/lib/types";

export default function LibraryPage() {
  const router = useRouter();
  const hydrated = useHydrated();
  const recipes = useRecipes();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sharing, setSharing] = useState<Recipe[] | null>(null);

  const q = query.trim().toLowerCase();
  const visible = q
    ? recipes.filter(
        (r) => r.title.toLowerCase().includes(q) || r.ingredients.some((i) => i.name.toLowerCase().includes(q)),
      )
    : recipes;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function makeList() {
    // Opens the "add recipes" flow on the shopping page, where the user marks what they already have.
    router.push(`/shopping/?add=${[...selected].map(encodeURIComponent).join(",")}`);
  }

  if (!hydrated) return <p className="py-10 text-center text-stone-400">טוען…</p>;

  return (
    <div className={selected.size > 0 ? "pb-20" : undefined}>
      {sharing && <ShareRecipeModal recipes={sharing} onClose={() => setSharing(null)} />}
      <h1 className="mb-4 text-3xl font-bold">המתכונים שלי</h1>

      {recipes.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-stone-300 bg-white p-8 text-center">
          <p className="mb-4 text-lg text-stone-600">עוד אין מתכונים. צלמו מתכון או הדביקו טקסט כדי להתחיל.</p>
          <Link href="/add" className="inline-block rounded-xl bg-amber-600 px-6 py-3 text-lg font-bold text-white">
            + הוספת מתכון ראשון
          </Link>
        </div>
      ) : (
        <>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="חיפוש לפי שם או מצרך…"
            className="mb-3 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg focus:border-amber-500 focus:outline-none"
          />
          <p className="mb-3 text-sm text-stone-500">סמנו מתכונים כדי ליצור מהם רשימת קניות משותפת או לשתף אותם יחד.</p>
          <ul className="space-y-3">
            {visible.map((r) => {
              const isSel = selected.has(r.id);
              const timed = countTimedSteps(r.steps);
              return (
                <li
                  key={r.id}
                  className={`flex items-stretch overflow-hidden rounded-2xl border bg-white shadow-sm ${
                    isSel ? "border-amber-500 ring-2 ring-amber-300" : "border-stone-200"
                  }`}
                >
                  <label className="flex cursor-pointer items-center px-4" aria-label={`בחירת ${r.title}`}>
                    <input
                      type="checkbox"
                      checked={isSel}
                      onChange={() => toggle(r.id)}
                      className="h-6 w-6 accent-amber-600"
                    />
                  </label>
                  <Link href={`/recipe/?id=${encodeURIComponent(r.id)}`} className="min-w-0 flex-1 py-4 ps-1 pe-4">
                    <div className="truncate text-xl font-bold">{r.title}</div>
                    <div className="mt-1 text-sm text-stone-500">
                      {r.ingredients.length} מצרכים · {r.steps.length} שלבים
                      {timed > 0 && ` · ⏱ ${timed}`}
                    </div>
                  </Link>
                  <button
                    onClick={() => setSharing([r])}
                    className="flex w-14 shrink-0 items-center justify-center border-s border-stone-100 text-xl text-stone-500 hover:bg-stone-50"
                    aria-label={`שיתוף ${r.title}`}
                    title="שיתוף מתכון"
                  >
                    📤
                  </button>
                </li>
              );
            })}
          </ul>
          {visible.length === 0 && <p className="py-6 text-center text-stone-500">לא נמצאו מתכונים.</p>}
        </>
      )}

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 px-4">
          <div className="mx-auto flex max-w-2xl gap-2">
            <button onClick={makeList} className="flex-1 rounded-xl bg-emerald-600 py-4 text-lg font-bold text-white shadow-xl">
              🛒 הוספה לרשימת הקניות ({selected.size})
            </button>
            <button
              onClick={() => setSharing(recipes.filter((r) => selected.has(r.id)))}
              className="rounded-xl bg-white px-4 py-4 font-semibold text-emerald-700 shadow-xl"
              aria-label={`שיתוף ${selected.size} מתכונים`}
            >
              📤 שיתוף
            </button>
            <button onClick={() => setSelected(new Set())} className="rounded-xl bg-white px-4 py-4 font-semibold shadow-xl">
              נקה
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
