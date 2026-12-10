"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import AddRecipesToList from "@/components/AddRecipesToList";
import { displayAmount, normalizeAmount } from "@/lib/amounts";
import { recipesStore, shoppingStore } from "@/lib/recipes";
import { mergeItems, normalizeUnit } from "@/lib/shopping";
import { useHydrated } from "@/lib/store";
import type { ShoppingItem } from "@/lib/types";

export default function ShoppingPageWrapper() {
  return (
    <Suspense fallback={<p className="py-10 text-center text-stone-400">טוען…</p>}>
      <ShoppingPage />
    </Suspense>
  );
}

function ShoppingPage() {
  const hydrated = useHydrated();
  const router = useRouter();
  // /shopping/?add=id1,id2 (from the library) opens the add flow with those recipes selected.
  const addParam = useSearchParams().get("add");
  const [flow, setFlow] = useState<{ open: boolean; preselected: string[] }>(() => ({
    open: Boolean(addParam),
    preselected: addParam ? addParam.split(",").filter(Boolean) : [],
  }));
  const [toast, setToast] = useState<string | null>(null);
  const list = shoppingStore.useValue();
  const recipes = recipesStore.useValue();
  const [newItem, setNewItem] = useState("");
  const [copied, setCopied] = useState(false);

  if (!hydrated) return <p className="py-10 text-center text-stone-400">טוען…</p>;

  const listRecipes = recipes.filter((r) => list.recipeIds.includes(r.id));
  const open = list.items.filter((i) => !i.checked);
  const done = list.items.filter((i) => i.checked);

  const update = (items: ShoppingItem[]) => shoppingStore.set({ ...list, items, updatedAt: Date.now() });
  const toggle = (key: string) => update(list.items.map((i) => (i.key === key ? { ...i, checked: !i.checked } : i)));

  function addManual(e: React.FormEvent) {
    e.preventDefault();
    const raw = newItem.trim();
    if (!raw) return;
    // Accept "2 ק"ג תפוחי אדמה", "חצי כוס סוכר" or just "חלב" (amount defaults to 1).
    const m =
      raw.match(/^([\d.,/½¼¾⅓⅔ ]+)\s+(\S+)\s+(.+)$/) ??
      raw.match(/^(חצי|רבע|שליש|אחד|אחת|שניים|שתיים|שני|שתי|שלושה|שלוש|ארבעה|ארבע|חמישה|חמש)\s+(\S+)\s+(.+)$/);
    const [amount, unit, name] = m ? [normalizeAmount(m[1]), normalizeUnit(m[2]), m[3]] : ["1", "", raw];
    // Merges with an existing item of the same name + unit instead of duplicating it.
    update(mergeItems(list.items, [{ key: "", name, amount, unit, checked: false, sources: [], manual: true }]));
    setNewItem("");
  }

  function asText() {
    return open.map((i) => `• ${[displayAmount(i.amount), i.unit, i.name].filter(Boolean).join(" ")}`).join("\n");
  }

  async function share() {
    const text = `רשימת קניות\n${asText()}`;
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        /* user cancelled, fall through to copy */
      }
    }
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div>
      <h1 className="mb-1 text-3xl font-bold">רשימת קניות</h1>
      {listRecipes.length > 0 && (
        <p className="mb-4 text-stone-600">
          מתוך:{" "}
          {listRecipes.map((r, idx) => (
            <span key={r.id}>
              {idx > 0 && ", "}
              <Link href={`/recipe/?id=${encodeURIComponent(r.id)}`} className="font-semibold text-amber-700">
                {r.title}
              </Link>
            </span>
          ))}
        </p>
      )}

      <button
        onClick={() => setFlow({ open: true, preselected: [] })}
        className="mb-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-lg font-bold text-white shadow"
      >
        <span aria-hidden>📖</span> הוסף מתכון לרשימה
      </button>

      {toast && (
        <p role="status" className="mb-3 rounded-xl bg-emerald-50 p-3 font-medium text-emerald-800">
          {toast}
        </p>
      )}

      <form onSubmit={addManual} className="mb-4 flex gap-2">
        <input
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          placeholder='או פריט בודד — למשל "2 ליטר חלב"'
          className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg focus:border-amber-500 focus:outline-none"
        />
        <button className="rounded-xl bg-amber-600 px-5 text-2xl font-bold text-white" aria-label="הוספה">
          +
        </button>
      </form>

      {list.items.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-stone-300 bg-white p-8 text-center text-stone-600">
          <p className="mb-4 text-lg">הרשימה ריקה.</p>
          <Link href="/" className="font-semibold text-amber-700">
            או בחרו מתכונים מהספר ←
          </Link>
        </div>
      ) : (
        <>
          <ItemList items={open} onToggle={toggle} />
          {done.length > 0 && (
            <>
              <h2 className="mt-6 mb-2 text-lg font-bold text-stone-500">בעגלה ({done.length})</h2>
              <ItemList items={done} onToggle={toggle} />
            </>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            <button onClick={share} className="rounded-xl bg-stone-900 px-4 py-3 font-semibold text-white">
              {copied ? "הועתק ✓" : "שיתוף / העתקה"}
            </button>
            {done.length > 0 && (
              <button onClick={() => update(open)} className="rounded-xl bg-white px-4 py-3 font-semibold shadow-sm">
                הסרת מסומנים
              </button>
            )}
            <button
              onClick={() => {
                if (confirm("לנקות את כל הרשימה?")) shoppingStore.set({ recipeIds: [], items: [], updatedAt: Date.now() });
              }}
              className="rounded-xl bg-white px-4 py-3 font-semibold text-red-600 shadow-sm"
            >
              ניקוי הרשימה
            </button>
          </div>
        </>
      )}

      {flow.open && (
        <AddRecipesToList
          recipes={recipes}
          initialSelected={flow.preselected}
          onClose={(added) => {
            setFlow({ open: false, preselected: [] });
            if (addParam) router.replace("/shopping/");
            if (added != null) {
              setToast(added ? `נוספו ${added} פריטים לרשימה ✓` : null);
              setTimeout(() => setToast(null), 3000);
            }
          }}
        />
      )}
    </div>
  );
}

function ItemList({ items, onToggle }: { items: ShoppingItem[]; onToggle: (key: string) => void }) {
  if (items.length === 0) return <p className="py-4 text-center text-lg text-emerald-700">הכול בעגלה! 🎉</p>;
  return (
    <ul className="divide-y divide-stone-200 rounded-2xl bg-white shadow-sm">
      {items.map((item) => (
        <li key={item.key}>
          <button
            onClick={() => onToggle(item.key)}
            className="flex w-full items-center gap-3 px-4 py-4 text-start"
            aria-pressed={item.checked}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 ${
                item.checked ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-300"
              }`}
              aria-hidden
            >
              {item.checked && "✓"}
            </span>
            <span className={`flex-1 ${item.checked ? "text-stone-400 line-through" : ""}`}>
              <span className="text-xl">
                <strong>
                  <span className="num">{displayAmount(item.amount)}</span> {item.unit}{" "}
                </strong>
                {item.name}
              </span>
              {item.sources.length > 1 && (
                <span className="block text-sm text-stone-500">{item.sources.join(" · ")}</span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
