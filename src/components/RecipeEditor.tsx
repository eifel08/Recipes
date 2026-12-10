"use client";

import { useState } from "react";
import { normalizeIngredient } from "@/lib/shopping";
import type { Ingredient, ParsedRecipe, Step } from "@/lib/types";

/** Editable form for a recipe — used to review AI output before saving, and to edit saved recipes. */
export default function RecipeEditor({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: ParsedRecipe;
  submitLabel: string;
  onSubmit: (r: ParsedRecipe) => void;
  onCancel?: () => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [ingredients, setIngredients] = useState<Ingredient[]>(
    initial.ingredients.length ? initial.ingredients : [{ name: "", amount: "", unit: "" }],
  );
  const [steps, setSteps] = useState<Step[]>(
    initial.steps.length ? initial.steps : [{ stepNumber: 1, instruction: "", durationInMinutes: null }],
  );

  const setIng = (i: number, patch: Partial<Ingredient>) =>
    setIngredients((prev) => prev.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  const setStep = (i: number, patch: Partial<Step>) =>
    setSteps((prev) => prev.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({
      title: title.trim() || "מתכון ללא שם",
      ingredients: ingredients
        .map((i) => normalizeIngredient({ name: i.name.trim(), amount: i.amount, unit: i.unit.trim() }))
        .filter((i) => i.name),
      steps: steps
        .filter((s) => s.instruction.trim())
        .map((s, idx) => ({ ...s, instruction: s.instruction.trim(), stepNumber: idx + 1 })),
    });
  }

  const input = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-base focus:border-amber-500 focus:outline-none";

  return (
    <form onSubmit={submit} className="space-y-6">
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-stone-600">שם המתכון</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className={`${input} w-full text-xl font-bold`} />
      </label>

      <section>
        <h2 className="mb-2 text-lg font-bold">מצרכים</h2>
        <ul className="space-y-2">
          {ingredients.map((ing, i) => (
            <li key={i} className="flex gap-2">
              <input
                value={ing.amount}
                onChange={(e) => setIng(i, { amount: e.target.value })}
                placeholder="1"
                className={`${input} w-16 text-center`}
                dir="ltr"
              />
              <input
                value={ing.unit}
                onChange={(e) => setIng(i, { unit: e.target.value })}
                placeholder="יחידה"
                className={`${input} w-20`}
              />
              <input
                value={ing.name}
                onChange={(e) => setIng(i, { name: e.target.value })}
                placeholder="מצרך"
                className={`${input} min-w-0 flex-1`}
              />
              <button
                type="button"
                onClick={() => setIngredients((p) => p.filter((_, idx) => idx !== i))}
                className="px-2 text-stone-400 hover:text-red-600"
                aria-label="הסרת מצרך"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setIngredients((p) => [...p, { name: "", amount: "", unit: "" }])}
          className="mt-2 font-semibold text-amber-700"
        >
          + הוספת מצרך
        </button>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">אופן ההכנה</h2>
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li key={i} className="rounded-xl border border-stone-200 bg-white p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-amber-700">שלב {i + 1}</span>
                <button
                  type="button"
                  onClick={() => setSteps((p) => p.filter((_, idx) => idx !== i))}
                  className="px-2 text-stone-400 hover:text-red-600"
                  aria-label="הסרת שלב"
                >
                  ✕
                </button>
              </div>
              <textarea
                value={s.instruction}
                onChange={(e) => setStep(i, { instruction: e.target.value })}
                rows={3}
                className={`${input} w-full`}
              />
              <label className="mt-2 flex items-center gap-2 text-sm text-stone-600">
                ⏱ זמן (דקות):
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={s.durationInMinutes ?? ""}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    setStep(i, { durationInMinutes: Number.isFinite(v) && v > 0 ? v : null });
                  }}
                  placeholder="—"
                  className={`${input} w-24`}
                />
              </label>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={() => setSteps((p) => [...p, { stepNumber: p.length + 1, instruction: "", durationInMinutes: null }])}
          className="mt-2 font-semibold text-amber-700"
        >
          + הוספת שלב
        </button>
      </section>

      <div className="sticky bottom-[calc(8.5rem+env(safe-area-inset-bottom))] flex gap-2">
        <button type="submit" className="flex-1 rounded-xl bg-amber-600 py-4 text-lg font-bold text-white shadow-lg">
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-xl bg-stone-200 px-5 py-4 text-lg font-semibold">
            ביטול
          </button>
        )}
      </div>
    </form>
  );
}
