"use client";

import { useState } from "react";
import Modal from "@/components/Modal";
import { displayAmount } from "@/lib/amounts";
import { shoppingStore } from "@/lib/recipes";
import { aggregateIngredients, mergeItems } from "@/lib/shopping";
import type { Recipe } from "@/lib/types";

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
  const [query, setQuery] = useState("");

  const chosen = recipes.filter((r) => selected.has(r.id));
  const items = aggregateIngredients(chosen);
  const remaining = items.filter((i) => !haveAtHome.has(i.key));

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
        סמנו <strong>&quot;יש לי בבית&quot;</strong> ליד מה שלא צריך לקנות. השאר יתווסף לרשימה.
      </p>
      <p className="mb-3 text-sm text-stone-500">{chosen.map((r) => r.title).join(" · ")}</p>

      <ul className="mb-4 max-h-[50vh] divide-y divide-stone-200 overflow-y-auto rounded-xl border border-stone-200">
        {items.map((item) => {
          const have = haveAtHome.has(item.key);
          return (
            <li key={item.key}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-3">
                <input
                  type="checkbox"
                  checked={have}
                  onChange={() => toggle(haveAtHome, setHaveAtHome, item.key)}
                  className="h-6 w-6 shrink-0 accent-emerald-600"
                  aria-label={`יש לי בבית: ${item.name}`}
                />
                <span className={`flex-1 text-lg ${have ? "text-stone-400 line-through" : ""}`}>
                  <strong>
                    <span className="num">{displayAmount(item.amount)}</span> {item.unit}
                  </strong>{" "}
                  {item.name}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${have ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-500"}`}>
                  יש לי בבית
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <div className="flex gap-2">
        <button
          onClick={() => setStage("pick")}
          className="rounded-xl bg-stone-100 px-4 py-4 font-semibold"
        >
          → מתכונים
        </button>
        <button
          onClick={add}
          disabled={remaining.length === 0}
          className="flex-1 rounded-xl bg-emerald-600 py-4 text-lg font-bold text-white disabled:opacity-40"
        >
          {remaining.length === 0 ? "יש הכל בבית 🎉" : `הוספת ${remaining.length} פריטים לרשימה`}
        </button>
      </div>
    </Modal>
  );
}
