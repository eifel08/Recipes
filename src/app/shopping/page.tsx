"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import AddRecipesToList, { PartialInput } from "@/components/AddRecipesToList";
import { displayAmount, normalizeAmount } from "@/lib/amounts";
import { recipesStore, shoppingStore } from "@/lib/recipes";
import { applyHaveToItem, hasNumericAmount, mergeItems, normalizeUnit, subtractHave } from "@/lib/shopping";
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
  /** Feedback line; `undo` restores the list as it was before the change. */
  const [toast, setToast] = useState<{ text: string; undo?: ShoppingItem[] } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (text: string, undo?: ShoppingItem[]) => {
    setToast({ text, undo });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 6000 : 3000);
  };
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

  /** "יש לי חלק": subtract what's at home; remove the item when nothing is left to buy. */
  function applyHave(key: string, input: string) {
    const item = list.items.find((i) => i.key === key);
    if (!item) return;
    const { item: next, result } = applyHaveToItem(item, input);
    if (!result.ok) return;
    const before = list.items;
    update(next ? before.map((i) => (i.key === key ? next : i)) : before.filter((i) => i.key !== key));
    showToast(
      next
        ? `עודכן: צריך לקנות עוד ${displayAmount(next.amount)}${next.unit ? ` ${next.unit}` : ""} ${item.name}`
        : `"${item.name}" הוסר מהרשימה — יש מספיק בבית`,
      before,
    );
  }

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
        <div role="status" className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-emerald-50 p-3 font-medium text-emerald-800">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              onClick={() => {
                update(toast.undo!);
                setToast(null);
              }}
              className="shrink-0 rounded-lg bg-white px-3 py-1 text-sm font-bold text-emerald-800 shadow-sm"
            >
              ביטול
            </button>
          )}
        </div>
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
          <ItemList items={open} onToggle={toggle} onApplyHave={applyHave} />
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
              if (added) showToast(`נוספו ${added} פריטים לרשימה ✓`);
            }
          }}
        />
      )}
    </div>
  );
}

function ItemList({
  items,
  onToggle,
  onApplyHave,
}: {
  items: ShoppingItem[];
  onToggle: (key: string) => void;
  onApplyHave?: (key: string, input: string) => void;
}) {
  if (items.length === 0) return <p className="py-4 text-center text-lg text-emerald-700">הכול בעגלה! 🎉</p>;
  return (
    <ul className="divide-y divide-stone-200 rounded-2xl bg-white shadow-sm">
      {items.map((item) => (
        <ItemRow key={item.key} item={item} onToggle={onToggle} onApplyHave={onApplyHave} />
      ))}
    </ul>
  );
}

function ItemRow({
  item,
  onToggle,
  onApplyHave,
}: {
  item: ShoppingItem;
  onToggle: (key: string) => void;
  onApplyHave?: (key: string, input: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const canPartial = Boolean(onApplyHave) && !item.checked && hasNumericAmount(item.amount);
  const result = value.trim() ? subtractHave(item, value) : undefined;

  return (
    <li>
      <div className="flex items-center">
        <button
          onClick={() => onToggle(item.key)}
          className="flex min-w-0 flex-1 items-center gap-3 px-4 py-4 text-start"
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
            {item.sources.length > 1 && <span className="block text-sm text-stone-500">{item.sources.join(" · ")}</span>}
          </span>
        </button>
        {canPartial && (
          <button
            onClick={() => {
              setEditing((e) => !e);
              setValue("");
            }}
            aria-expanded={editing}
            className={`me-3 shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
              editing ? "bg-amber-200 text-amber-900" : "text-stone-500 hover:bg-stone-100"
            }`}
          >
            יש לי חלק
          </button>
        )}
      </div>
      {editing && canPartial && (
        <div className="px-4 pb-3">
          <PartialInput
            itemName={item.name}
            unit={item.unit}
            value={value}
            onChange={setValue}
            result={result}
            submitLabel={result?.ok && result.covered ? "הסרה מהרשימה" : "עדכון"}
            onSubmit={() => {
              if (!result?.ok) return;
              onApplyHave?.(item.key, value);
              setEditing(false);
            }}
          />
        </div>
      )}
    </li>
  );
}
