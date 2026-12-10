"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { displayAmount } from "@/lib/amounts";
import { shoppingStore } from "@/lib/recipes";
import { aggregateIngredients, hasNumericAmount, mergeItems, subtractHave, type HaveResult } from "@/lib/shopping";
import type { Recipe, ShoppingItem } from "@/lib/types";

/**
 * "הוסף מתכון לרשימה": pick recipes → check what you already have at home →
 * only the remaining ingredients are merged into the shopping list.
 */
export default function AddRecipesToList({
  recipes,
  initialSelected = [],
  onClose,
}: {
  recipes: Recipe[];
  initialSelected?: string[];
  onClose: (added: number | null) => void;
}) {
  const valid = initialSelected.filter((id) => recipes.some((r) => r.id === id));
  const [stage, setStage] = useState<"pick" | "have">(valid.length ? "have" : "pick");
  const [selected, setSelected] = useState<Set<string>>(new Set(valid));
  const [haveAtHome, setHaveAtHome] = useState<Set<string>>(new Set());
  /** Partial "have at home" input per item key (only for items with a numeric amount). */
  const [partial, setPartial] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");

  const chosen = recipes.filter((r) => selected.has(r.id));
  const items = aggregateIngredients(chosen);
  // What will actually be added: full "have" items are dropped, partial ones reduced.
  const partialResults: Record<string, HaveResult> = {};
  for (const [key, value] of Object.entries(partial)) {
    const item = items.find((i) => i.key === key);
    if (item && !haveAtHome.has(key) && value.trim()) partialResults[key] = subtractHave(item, value);
  }
  const hasErrors = Object.values(partialResults).some((r) => !r.ok);
  const remaining: ShoppingItem[] = items.flatMap((i) => {
    if (haveAtHome.has(i.key)) return [];
    const r = partialResults[i.key];
    if (r?.ok) return r.covered ? [] : [{ ...i, amount: r.remaining }];
    return [i];
  });

  const toggle = <T,>(set: Set<T>, setter: (s: Set<T>) => void, v: T) => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    setter(next);
  };

  function add() {
    shoppingStore.set((prev) => ({
      recipeIds: [...new Set([...prev.recipeIds, ...chosen.map((r) => r.id)])],
      items: mergeItems(prev.items, remaining),
      updatedAt: Date.now(),
    }));
    onClose(remaining.length);
  }

  if (stage === "pick") {
    const q = query.trim().toLowerCase();
    const visible = q ? recipes.filter((r) => r.title.toLowerCase().includes(q)) : recipes;
    return (
      <Modal title="הוסף מתכון לרשימה" onClose={() => onClose(null)}>
        {recipes.length === 0 ? (
          <p className="py-6 text-center text-stone-600">אין עדיין מתכונים שמורים.</p>
        ) : (
          <>
            <p className="mb-3 text-stone-600">בחרו מתכון אחד או יותר:</p>
            {recipes.length > 6 && (
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="חיפוש מתכון…"
                className="mb-3 w-full rounded-xl border border-stone-300 px-4 py-3 text-lg focus:border-amber-500 focus:outline-none"
              />
            )}
            <ul className="mb-4 max-h-[50vh] space-y-2 overflow-y-auto">
              {visible.map((r) => {
                const on = selected.has(r.id);
                return (
                  <li key={r.id}>
                    <label
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 ${
                        on ? "border-amber-500 bg-amber-50" : "border-stone-200"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => toggle(selected, setSelected, r.id)}
                        className="h-6 w-6 accent-amber-600"
                      />
                      <span className="flex-1">
                        <span className="block text-lg font-bold">{r.title}</span>
                        <span className="text-sm text-stone-500">{r.ingredients.length} מצרכים</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <button
          onClick={() => {
            setHaveAtHome(new Set());
            setPartial({});
            setStage("have");
          }}
          disabled={selected.size === 0}
          className="w-full rounded-xl bg-amber-600 py-4 text-lg font-bold text-white disabled:opacity-40"
        >
          המשך ({selected.size}) ←
        </button>
      </Modal>
    );
  }

  return (
    <Modal title="מה כבר יש לכם בבית?" onClose={() => onClose(null)}>
      <p className="mb-1 text-stone-600">
        סמנו <strong>&quot;יש לי הכל&quot;</strong> כשלא צריך לקנות, או <strong>&quot;יש לי חלק&quot;</strong> כדי להוריד כמות.
      </p>
      <p className="mb-3 text-sm text-stone-500">{chosen.map((r) => r.title).join(" · ")}</p>

      <ul className="mb-4 max-h-[55vh] divide-y divide-stone-200 overflow-y-auto rounded-xl border border-stone-200">
        {items.map((item) => {
          const haveAll = haveAtHome.has(item.key);
          const partialOpen = item.key in partial && !haveAll;
          const result = partialResults[item.key];
          const canPartial = hasNumericAmount(item.amount);
          return (
            <li key={item.key} className="px-3 py-3">
              <div className="flex items-center gap-3">
                <span className={`min-w-0 flex-1 text-lg ${haveAll || (result?.ok && result.covered) ? "text-stone-400 line-through" : ""}`}>
                  <strong>
                    <span className="num">{displayAmount(item.amount)}</span> {item.unit}
                  </strong>{" "}
                  {item.name}
                </span>
                {canPartial && !haveAll && (
                  <button
                    type="button"
                    onClick={() =>
                      setPartial((p) => {
                        const next = { ...p };
                        if (item.key in next) delete next[item.key];
                        else next[item.key] = "";
                        return next;
                      })
                    }
                    aria-expanded={partialOpen}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                      partialOpen ? "bg-amber-200 text-amber-900" : "bg-stone-100 text-stone-600"
                    }`}
                  >
                    יש לי חלק
                  </button>
                )}
                <label
                  className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
                    haveAll ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-600"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={haveAll}
                    onChange={() => toggle(haveAtHome, setHaveAtHome, item.key)}
                    className="h-5 w-5 accent-emerald-600"
                    aria-label={`יש לי הכל בבית: ${item.name}`}
                  />
                  יש לי הכל
                </label>
              </div>

              {partialOpen && (
                <PartialInput
                  itemName={item.name}
                  unit={item.unit}
                  value={partial[item.key]}
                  onChange={(v) => setPartial((p) => ({ ...p, [item.key]: v }))}
                  result={result}
                />
              )}
            </li>
          );
        })}
      </ul>

      {hasErrors && (
        <p role="alert" className="mb-2 text-sm font-medium text-red-700">
          יש כמות שלא הצלחנו להבין — תקנו אותה או סגרו את &quot;יש לי חלק&quot;.
        </p>
      )}
      <div className="flex gap-2">
        <button onClick={() => setStage("pick")} className="rounded-xl bg-stone-100 px-4 py-4 font-semibold">
          → מתכונים
        </button>
        <button
          onClick={add}
          disabled={remaining.length === 0 || hasErrors}
          className="flex-1 rounded-xl bg-emerald-600 py-4 text-lg font-bold text-white disabled:opacity-40"
        >
          {remaining.length === 0 ? "יש הכל בבית 🎉" : `הוספת ${remaining.length} פריטים לרשימה`}
        </button>
      </div>
    </Modal>
  );
}

/** Inline "how much do you have?" field with a live preview of what's left to buy. */
export function PartialInput({
  itemName,
  unit,
  value,
  onChange,
  result,
  onSubmit,
  submitLabel,
}: {
  itemName: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  result?: HaveResult;
  onSubmit?: () => void;
  submitLabel?: string;
}) {
  // Focus once when opened, without the browser's focus-scroll (iOS centres the field,
  // which made the list jump). Only nudge it into view if it's actually out of sight.
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const box = el.getBoundingClientRect();
    const scroller = el.closest("ul") ?? document.documentElement;
    const view = scroller.getBoundingClientRect();
    if (box.bottom > view.bottom || box.top < view.top) el.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div className="mt-2 rounded-xl bg-amber-50 p-2.5">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.();
        }}
      >
        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-stone-700">
          <span className="shrink-0">יש לי:</span>
          <input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="למשל: חצי, 1/2, 0.5"
            inputMode="text"
            dir="auto"
            ref={inputRef}
            aria-label={`כמה ${itemName} יש לכם בבית`}
            className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-base focus:border-amber-500 focus:outline-none"
          />
          {unit && <span className="shrink-0 font-semibold">{unit}</span>}
        </label>
        {onSubmit && (
          <button type="submit" className="shrink-0 rounded-lg bg-amber-600 px-3 py-2 text-sm font-bold text-white">
            {submitLabel ?? "עדכון"}
          </button>
        )}
      </form>
      {result && (
        <p
          aria-live="polite"
          className={`mt-1.5 text-sm font-medium ${!result.ok ? "text-red-700" : result.covered ? "text-emerald-700" : "text-stone-700"}`}
        >
          {!result.ok ? (
            result.error
          ) : result.covered ? (
            "✓ יש מספיק בבית — לא צריך לקנות"
          ) : (
            <>
              צריך לקנות עוד: <strong className="num">{displayAmount(result.remaining)}</strong> {unit}
            </>
          )}
        </p>
      )}
    </div>
  );
}
