"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { stepTimerLabel } from "@/components/CookingView";
import { displayAmount } from "@/lib/amounts";
import { normalizeIngredient } from "@/lib/shopping";
import { formatMs, remainingOf, startTimer, useTimers } from "@/lib/timers";
import type { Recipe } from "@/lib/types";
import { useWakeLock } from "@/lib/useWakeLock";

interface Progress {
  stage: "prep" | "cook" | "done";
  step: number;
  ready: number[];
}

const storageKey = (id: string) => `prepare:${id}`;

/** Restores progress for this recipe in this browser session (survives a refresh or screen lock). */
function loadProgress(recipe: Recipe): Progress {
  try {
    const raw = sessionStorage.getItem(storageKey(recipe.id));
    if (raw) {
      const p = JSON.parse(raw) as Progress;
      return { ...p, step: Math.min(Math.max(0, p.step), Math.max(0, recipe.steps.length - 1)) };
    }
  } catch {
    /* ignore */
  }
  return { stage: "prep", step: 0, ready: [] };
}

/**
 * Guided "הכן" mode.
 * Stage 1: check off each ingredient as it's gathered/prepared.
 * Stage 2: one step at a time in large text, with a one-tap timer for timed steps.
 */
export default function PrepareMode({ recipe }: { recipe: Recipe }) {
  const [progress, setProgress] = useState<Progress>(() => loadProgress(recipe));
  useWakeLock(true);

  useEffect(() => {
    sessionStorage.setItem(storageKey(recipe.id), JSON.stringify(progress));
  }, [recipe.id, progress]);

  const exitHref = `/recipe/?id=${encodeURIComponent(recipe.id)}`;
  const update = (patch: Partial<Progress>) => setProgress((p) => ({ ...p, ...patch }));

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <Link href={exitHref} className="rounded-lg px-2 py-2 font-semibold text-stone-600">
          ✕ יציאה
        </Link>
        <h1 className="truncate text-lg font-bold">{recipe.title}</h1>
      </div>

      <ol className="mb-5 grid grid-cols-2 gap-2 text-center text-sm font-bold" aria-label="שלבי ההכנה">
        <li>
          <button
            onClick={() => update({ stage: "prep" })}
            className={`w-full rounded-xl py-2 ${progress.stage === "prep" ? "bg-amber-600 text-white" : "bg-stone-200 text-stone-600"}`}
            aria-current={progress.stage === "prep" ? "step" : undefined}
          >
            1 · הכנת מצרכים
          </button>
        </li>
        <li>
          <button
            onClick={() => update({ stage: "cook" })}
            className={`w-full rounded-xl py-2 ${progress.stage !== "prep" ? "bg-amber-600 text-white" : "bg-stone-200 text-stone-600"}`}
            aria-current={progress.stage !== "prep" ? "step" : undefined}
          >
            2 · בישול שלב אחר שלב
          </button>
        </li>
      </ol>

      {progress.stage === "prep" && (
        <PrepStage
          recipe={recipe}
          ready={new Set(progress.ready)}
          onChange={(ready) => update({ ready: [...ready] })}
          onNext={() => update({ stage: "cook" })}
        />
      )}
      {progress.stage === "cook" && (
        <CookStage
          recipe={recipe}
          step={progress.step}
          onStep={(step) => update({ step })}
          onBackToPrep={() => update({ stage: "prep" })}
          onFinish={() => update({ stage: "done" })}
        />
      )}
      {progress.stage === "done" && (
        <div className="rounded-3xl bg-emerald-50 p-8 text-center">
          <p className="mb-2 text-5xl" aria-hidden>
            🎉
          </p>
          <h2 className="mb-2 text-3xl font-extrabold text-emerald-800">בתיאבון!</h2>
          <p className="mb-6 text-lg text-emerald-900">סיימתם את כל השלבים.</p>
          <div className="flex flex-col gap-2">
            <Link
              href={exitHref}
              onClick={() => sessionStorage.removeItem(storageKey(recipe.id))}
              className="rounded-xl bg-emerald-600 py-3 text-lg font-bold text-white"
            >
              חזרה למתכון
            </Link>
            <button onClick={() => update({ stage: "cook", step: recipe.steps.length - 1 })} className="py-2 text-emerald-800 underline">
              חזרה לשלב האחרון
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PrepStage({
  recipe,
  ready,
  onChange,
  onNext,
}: {
  recipe: Recipe;
  ready: Set<number>;
  onChange: (ready: Set<number>) => void;
  onNext: () => void;
}) {
  const total = recipe.ingredients.length;
  const count = recipe.ingredients.filter((_, i) => ready.has(i)).length;
  const allReady = count === total;

  const toggle = (i: number) => {
    const next = new Set(ready);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    onChange(next);
  };

  return (
    <section>
      <div className="mb-3 flex items-end justify-between">
        <div>
          <h2 className="text-2xl font-bold">אספו את המצרכים</h2>
          <p className="text-stone-600">סמנו כל מצרך שהבאתם או הכנתם על השיש.</p>
        </div>
        <span className="text-lg font-bold text-amber-700 tabular-nums">
          {count}/{total}
        </span>
      </div>
      <ProgressBar value={total ? count / total : 1} />

      <ul className="mt-4 space-y-2">
        {recipe.ingredients.map(normalizeIngredient).map((ing, i) => {
          const on = ready.has(i);
          return (
            <li key={i}>
              <button
                onClick={() => toggle(i)}
                aria-pressed={on}
                className={`flex w-full items-center gap-4 rounded-2xl border-2 px-4 py-4 text-start text-xl transition ${
                  on ? "border-emerald-500 bg-emerald-50 text-stone-500" : "border-stone-200 bg-white"
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 text-xl font-bold ${
                    on ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-300"
                  }`}
                  aria-hidden
                >
                  {on && "✓"}
                </span>
                <span className={`flex-1 ${on ? "line-through" : ""}`}>
                  <strong>
                    <span className="num">{displayAmount(ing.amount)}</span> {ing.unit}
                  </strong>{" "}
                  {ing.name}
                </span>
                <span className={`text-sm font-semibold ${on ? "text-emerald-700" : "text-stone-400"}`}>
                  {on ? "מוכן" : "הבאתי"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex gap-2">
        {!allReady && total > 0 && (
          <button
            onClick={() => onChange(new Set(recipe.ingredients.map((_, i) => i)))}
            className="rounded-xl bg-white px-4 py-4 font-semibold shadow-sm"
          >
            סמן הכל
          </button>
        )}
        <button
          onClick={onNext}
          className={`flex-1 rounded-xl py-4 text-xl font-bold shadow-lg ${allReady ? "bg-emerald-600 text-white" : "bg-amber-600 text-white"}`}
        >
          {allReady ? "הכל מוכן! מתחילים לבשל ←" : "המשך לבישול ←"}
        </button>
      </div>
    </section>
  );
}

function CookStage({
  recipe,
  step,
  onStep,
  onBackToPrep,
  onFinish,
}: {
  recipe: Recipe;
  step: number;
  onStep: (n: number) => void;
  onBackToPrep: () => void;
  onFinish: () => void;
}) {
  const timers = useTimers();
  const [now, setNow] = useState<number | null>(null);
  const total = recipe.steps.length;
  const current = recipe.steps[step];
  const label = current ? stepTimerLabel(recipe, current.stepNumber) : "";
  const running = timers.find((t) => t.label === label);

  // Tick only while this step has a running timer, to show its countdown here too.
  const hasRunning = Boolean(running && running.endsAt != null);
  useEffect(() => {
    if (!hasRunning) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [hasRunning]);

  if (!current) {
    return (
      <div className="rounded-2xl bg-white p-6 text-center">
        <p className="mb-4 text-lg">אין שלבי הכנה במתכון הזה.</p>
        <button onClick={onFinish} className="rounded-xl bg-emerald-600 px-6 py-3 font-bold text-white">
          סיום
        </button>
      </div>
    );
  }

  const isLast = step === total - 1;
  const minutes = current.durationInMinutes;

  return (
    <section>
      <div className="mb-2 flex items-center justify-between text-lg font-bold">
        <span>
          שלב <span className="tabular-nums">{step + 1}</span> מתוך <span className="tabular-nums">{total}</span>
        </span>
        <button onClick={onBackToPrep} className="text-sm font-semibold text-amber-700">
          ← למצרכים
        </button>
      </div>
      <ProgressBar value={(step + 1) / total} />

      <div className="mt-4 rounded-3xl bg-stone-900 p-6 text-white shadow-xl" aria-live="polite">
        <p className="text-2xl leading-relaxed font-medium sm:text-3xl">{current.instruction}</p>

        {minutes != null && minutes > 0 && (
          <div className="mt-6 rounded-2xl bg-amber-500/15 p-4 ring-2 ring-amber-400">
            <p className="mb-3 text-lg font-semibold text-amber-200">
              ⏱ בשלב זה יש להמתין <span className="tabular-nums">{minutes}</span> דקות
            </p>
            {running && !running.finished ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-4xl font-bold tabular-nums">
                  <span className="num">{now != null ? formatMs(remainingOf(running, now)) : "…"}</span>
                </span>
                <span className="text-sm text-amber-100">{running.endsAt == null ? "מושהה" : "הטיימר פועל"}</span>
              </div>
            ) : running?.finished ? (
              <p className="text-2xl font-bold text-red-300">הזמן נגמר! ⏰</p>
            ) : (
              <button
                onClick={() => startTimer(label, minutes * 60_000)}
                className="w-full rounded-xl bg-amber-500 py-4 text-2xl font-extrabold text-stone-900 active:scale-[0.99]"
              >
                הפעל טיימר ל-{minutes} דקות
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mt-5 grid grid-cols-[1fr_2fr] gap-3">
        <button
          onClick={() => onStep(step - 1)}
          disabled={step === 0}
          className="rounded-2xl bg-white py-5 text-xl font-bold shadow-sm disabled:opacity-30"
        >
          → הקודם
        </button>
        <button
          onClick={() => (isLast ? onFinish() : onStep(step + 1))}
          className={`rounded-2xl py-5 text-xl font-extrabold text-white shadow-lg ${isLast ? "bg-emerald-600" : "bg-amber-600"}`}
        >
          {isLast ? "סיימתי ✓" : "השלב הבא ←"}
        </button>
      </div>

      <nav className="mt-5 flex flex-wrap justify-center gap-2" aria-label="מעבר לשלב">
        {recipe.steps.map((s, i) => (
          <button
            key={i}
            onClick={() => onStep(i)}
            aria-label={`שלב ${i + 1}`}
            aria-current={i === step ? "step" : undefined}
            className={`h-10 min-w-10 rounded-full text-sm font-bold ${
              i === step ? "bg-amber-600 text-white" : i < step ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-600"
            }`}
          >
            {s.durationInMinutes ? "⏱" : i + 1}
          </button>
        ))}
      </nav>
    </section>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div
      className="h-3 overflow-hidden rounded-full bg-stone-200"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
    >
      <div className="h-full rounded-full bg-amber-500 transition-all" style={{ width: `${value * 100}%` }} />
    </div>
  );
}
