"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { deleteRecipe, useRecipe } from "@/lib/recipes";
import { useHydrated } from "@/lib/store";
import { startTimer, useTimers } from "@/lib/timers";

const SIZES = ["text-lg", "text-xl", "text-2xl", "text-3xl"];

/** Keeps the screen on while cooking, where the Screen Wake Lock API is supported. */
function useWakeLock(enabled: boolean) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!enabled || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        sentinel = await navigator.wakeLock.request("screen");
        if (cancelled) return void sentinel.release();
        setActive(true);
        sentinel.addEventListener("release", () => setActive(false));
      } catch {
        setActive(false);
      }
    };
    // The lock is dropped whenever the tab is hidden; re-acquire on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release();
    };
  }, [enabled]);
  return active;
}

export default function CookingView({ id }: { id: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const recipe = useRecipe(id);
  const timers = useTimers();
  const [size, setSize] = useState(1);
  const [haveIngredients, setHaveIngredients] = useState<Set<number>>(new Set());
  const [doneSteps, setDoneSteps] = useState<Set<number>>(new Set());
  const wakeLock = useWakeLock(Boolean(recipe));

  if (!hydrated) return null;
  if (!recipe) {
    return (
      <div className="py-10 text-center">
        <p className="mb-4 text-stone-500">המתכון לא נמצא.</p>
        <Link href="/" className="font-semibold text-amber-700">
          חזרה לספר המתכונים
        </Link>
      </div>
    );
  }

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
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link href="/" className="rounded-lg px-2 py-2 text-stone-600" aria-label="חזרה">
          → חזרה
        </Link>
        <div className="flex items-center gap-1">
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
          <Link href={`/recipes/${id}/edit`} className="flex h-11 items-center rounded-lg bg-white px-3 font-semibold shadow-sm">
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
      <p className="mb-5 text-sm text-stone-500">{wakeLock ? "🔆 המסך יישאר דלוק בזמן הבישול" : " "}</p>

      <section className="mb-8">
        <h2 className="mb-3 text-2xl font-bold">מצרכים</h2>
        <ul className="divide-y divide-stone-200 rounded-2xl bg-white shadow-sm">
          {recipe.ingredients.map((ing, i) => {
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
                    {(ing.amount || ing.unit) && (
                      <strong className="font-bold">
                        {ing.amount && <span className="num">{ing.amount}</span>} {ing.unit}{" "}
                      </strong>
                    )}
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
            const label = `${recipe.title} · שלב ${step.stepNumber}`;
            const running = timers.some((t) => t.label === label && !t.finished);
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
                  <p className={`flex-1 leading-relaxed ${textSize} ${done ? "line-through" : ""}`}>{step.instruction}</p>
                </div>
                {step.durationInMinutes != null && step.durationInMinutes > 0 && (
                  <button
                    onClick={() => startTimer(label, step.durationInMinutes! * 60_000)}
                    className={`mt-3 ms-13 rounded-xl px-4 py-3 text-lg font-bold ${
                      running
                        ? "bg-emerald-100 text-emerald-800"
                        : isCurrent
                          ? "bg-amber-500 text-stone-900"
                          : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {running ? "⏱ טיימר פועל · הפעל נוסף" : `⏱ הפעל טיימר (${step.durationInMinutes} דק׳)`}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </article>
  );
}
