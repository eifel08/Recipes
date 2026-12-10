"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { displayAmount } from "@/lib/amounts";
import { normalizeIngredient } from "@/lib/shopping";
import { deleteRecipe } from "@/lib/recipes";
import type { Recipe } from "@/lib/types";
import { useWakeLock } from "@/lib/useWakeLock";
import ShareRecipeModal from "@/components/ShareRecipeModal";
import StepTimers, { StepText } from "@/components/StepTimers";

const SIZES = ["text-lg", "text-xl", "text-2xl", "text-3xl"];

/** Recipe overview: all ingredients and steps, with per-step timers and the "הכן" entry point. */
export default function CookingView({ recipe }: { recipe: Recipe }) {
  const router = useRouter();
  const [size, setSize] = useState(1);
  const [haveIngredients, setHaveIngredients] = useState<Set<number>>(new Set());
  const [doneSteps, setDoneSteps] = useState<Set<number>>(new Set());
  const [sharing, setSharing] = useState(false);
  const wakeLock = useWakeLock(true);
  const id = recipe.id;

  const toggle = (set: Set<number>, setter: (s: Set<number>) => void, i: number) => {
    const next = new Set(set);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setter(next);
  };
  const currentStep = recipe.steps.findIndex((_, i) => !doneSteps.has(i));
  const textSize = SIZES[size];

  return (
    <article>
      {sharing && <ShareRecipeModal recipes={[recipe]} onClose={() => setSharing(false)} />}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link href="/" className="shrink-0 rounded-lg px-2 py-2 whitespace-nowrap text-stone-600">
          → חזרה
        </Link>
        <div className="ms-auto flex items-center gap-1">
          <button
            onClick={() => setSize((s) => Math.max(0, s - 1))}
            className="h-11 w-11 rounded-lg bg-white text-base font-bold shadow-sm"
            aria-label="הקטנת טקסט"
          >
            א-
          </button>
          <button
            onClick={() => setSize((s) => Math.min(SIZES.length - 1, s + 1))}
            className="h-11 w-11 rounded-lg bg-white text-xl font-bold shadow-sm"
            aria-label="הגדלת טקסט"
          >
            א+
          </button>
          <button
            onClick={() => setSharing(true)}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white text-xl shadow-sm"
            aria-label="שיתוף מתכון"
            title="שיתוף מתכון"
          >
            <span aria-hidden>📤</span>
          </button>
          <Link href={`/edit/?id=${encodeURIComponent(id)}`} className="flex h-11 items-center rounded-lg bg-white px-3 font-semibold shadow-sm">
            עריכה
          </Link>
          <button
            onClick={() => {
              if (confirm(`למחוק את "${recipe.title}"?`)) {
                deleteRecipe(id);
                router.push("/");
              }
            }}
            className="h-11 rounded-lg bg-white px-3 font-semibold text-red-600 shadow-sm"
          >
            מחיקה
          </button>
        </div>
      </div>

      <h1 className="mb-1 text-3xl leading-tight font-extrabold">{recipe.title}</h1>
      {recipe.sourceUrl && (
        <a
          href={recipe.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-1 inline-block max-w-full truncate text-sm font-semibold text-amber-700 underline"
        >
          🔗 מקור: <span dir="ltr">{hostOf(recipe.sourceUrl)}</span>
        </a>
      )}
      <p className="mb-4 min-h-5 text-sm text-stone-500">{wakeLock && "🔆 המסך יישאר דלוק בזמן הבישול"}</p>

      <Link
        href={`/recipe/?id=${encodeURIComponent(id)}&mode=prepare`}
        className="mb-8 flex flex-col items-center justify-center rounded-2xl bg-amber-600 py-4 text-white shadow-lg active:scale-[0.99]"
      >
        <span className="text-3xl font-extrabold">
          <span aria-hidden>👩‍🍳</span> הכן
        </span>
        <span className="text-base font-semibold text-amber-100">איסוף מצרכים ← בישול שלב אחר שלב</span>
      </Link>

      <section className="mb-8">
        <h2 className="mb-3 text-2xl font-bold">מצרכים</h2>
        <ul className="divide-y divide-stone-200 rounded-2xl bg-white shadow-sm">
          {recipe.ingredients.map(normalizeIngredient).map((ing, i) => {
            const have = haveIngredients.has(i);
            return (
              <li key={i}>
                <button
                  onClick={() => toggle(haveIngredients, setHaveIngredients, i)}
                  className={`flex w-full items-center gap-3 px-4 py-3 text-start ${textSize} ${have ? "text-stone-400 line-through" : ""}`}
                  aria-pressed={have}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-sm ${
                      have ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-300"
                    }`}
                    aria-hidden
                  >
                    {have && "✓"}
                  </span>
                  <span>
                    <strong className="font-bold">
                      <span className="num">{displayAmount(ing.amount)}</span> {ing.unit}{" "}
                    </strong>
                    {ing.name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="mb-3 text-2xl font-bold">אופן ההכנה</h2>
        <ol className="space-y-3">
          {recipe.steps.map((step, i) => {
            const done = doneSteps.has(i);
            const isCurrent = i === currentStep;
            return (
              <li
                key={i}
                className={`rounded-2xl p-4 shadow-sm transition ${
                  isCurrent ? "bg-stone-900 text-white" : done ? "bg-stone-100 text-stone-400" : "bg-white"
                }`}
              >
                <div className="flex gap-3">
                  <button
                    onClick={() => toggle(doneSteps, setDoneSteps, i)}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold ${
                      done ? "bg-emerald-600 text-white" : isCurrent ? "bg-amber-500 text-stone-900" : "bg-stone-200 text-stone-700"
                    }`}
                    aria-label={done ? `סמן שלב ${step.stepNumber} כלא בוצע` : `סמן שלב ${step.stepNumber} כבוצע`}
                  >
                    {done ? "✓" : step.stepNumber}
                  </button>
                  <p className={`flex-1 leading-relaxed ${textSize} ${done ? "line-through" : ""}`}>
                    <StepText text={step.instruction} />
                  </p>
                </div>
                <div className="ms-13 mt-3 empty:hidden">
                  <StepTimers recipe={recipe} step={step} emphasize={isCurrent} />
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </article>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
