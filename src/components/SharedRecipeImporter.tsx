"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { displayAmount } from "@/lib/amounts";
import { addRecipe, useRecipes } from "@/lib/recipes";
import { decodeRecipes, payloadFromHash, ShareError, type SharedRecipe } from "@/lib/share";
import { normalizeIngredient } from "@/lib/shopping";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "preview"; recipes: SharedRecipe[] };

/** True when the page was opened from a share link (used to hold back other startup modals). */
export function isShareLinkOpen(): boolean {
  return typeof window !== "undefined" && payloadFromHash(window.location.hash) !== null;
}

/** Removes "#share=…" from the address bar without a navigation or a history entry. */
function clearHash() {
  const { pathname, search } = window.location;
  window.history.replaceState(null, "", pathname + search);
}

/**
 * Mounted once in the root layout. When the URL carries "#share=…" (a recipe link from
 * another user), decodes and validates it and offers to add the recipe(s) to this device.
 */
export default function SharedRecipeImporter() {
  const router = useRouter();
  const existing = useRecipes();
  const [state, setState] = useState<State>({ kind: "idle" });

  const check = useCallback(() => {
    const payload = payloadFromHash(window.location.hash);
    if (payload === null) return;
    setState({ kind: "loading" });
    decodeRecipes(payload)
      .then((recipes) => setState({ kind: "preview", recipes }))
      .catch((err) => {
        if (!(err instanceof ShareError)) console.error("[share] unexpected decode error", err);
        else console.warn(`[share] invalid link (${err.kind})`);
        setState({
          kind: "error",
          message: err instanceof ShareError ? err.message : "לא הצלחנו לקרוא את המתכון מהקישור.",
        });
      });
  }, []);

  useEffect(() => {
    // Reading the hash must wait for the client; then follow later hash changes too.
    const id = window.setTimeout(check, 0);
    window.addEventListener("hashchange", check);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("hashchange", check);
    };
  }, [check]);

  const close = () => {
    clearHash();
    setState({ kind: "idle" });
  };

  function save() {
    if (state.kind !== "preview") return;
    const saved = state.recipes.map((r) =>
      addRecipe({ title: r.title, ingredients: r.ingredients, steps: r.steps }, "shared", r.sourceUrl),
    );
    clearHash();
    setState({ kind: "idle" });
    router.push(saved.length === 1 ? `/recipe/?id=${encodeURIComponent(saved[0].id)}` : "/");
  }

  if (state.kind === "idle") return null;

  if (state.kind === "loading") {
    return (
      <Modal title="מתכון ששותף איתך" onClose={close}>
        <p className="py-6 text-center text-lg text-stone-500">פותח את המתכון…</p>
      </Modal>
    );
  }

  if (state.kind === "error") {
    return (
      <Modal title="לא ניתן לפתוח את הקישור" onClose={close}>
        <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-lg leading-relaxed font-medium text-red-700">
          {state.message}
        </p>
        <button onClick={close} className="w-full rounded-xl bg-stone-900 py-3 text-lg font-bold text-white">
          סגירה
        </button>
      </Modal>
    );
  }

  const { recipes } = state;
  const titles = new Set(existing.map((r) => r.title.trim()));
  const dupes = recipes.filter((r) => titles.has(r.title.trim())).length;
  const single = recipes.length === 1;

  return (
    <Modal title={single ? "מתכון ששותף איתך 🍲" : `${recipes.length} מתכונים ששותפו איתך 🍲`} onClose={close}>
      <div className="space-y-4">
        {recipes.map((r, idx) => (
          <RecipePreview key={idx} recipe={r} compact={!single} />
        ))}

        {dupes > 0 && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            {single ? "כבר יש בספר שלך מתכון בשם הזה." : `${dupes} מהמתכונים כבר קיימים בספר שלך בשם זהה.`} הוספה תיצור עותק נוסף.
          </p>
        )}

        <button onClick={save} className="w-full rounded-xl bg-amber-600 py-4 text-xl font-bold text-white shadow-lg">
          📖 הוסף לספר המתכונים{single ? "" : ` (${recipes.length})`}
        </button>
        <button onClick={close} className="w-full py-2 text-lg font-semibold text-stone-600 underline">
          לא עכשיו
        </button>
      </div>
    </Modal>
  );
}

function RecipePreview({ recipe, compact }: { recipe: SharedRecipe; compact: boolean }) {
  const shown = compact ? 0 : 8;
  return (
    <section className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
      <h3 className="text-xl font-extrabold">{recipe.title}</h3>
      <p className="mt-1 text-sm text-stone-500">
        {recipe.ingredients.length} מצרכים · {recipe.steps.length} שלבים
      </p>
      {shown > 0 && recipe.ingredients.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-stone-700">
          {recipe.ingredients.slice(0, shown).map((i, idx) => {
            const n = normalizeIngredient(i);
            return (
              <li key={idx}>
                • <span className="num">{displayAmount(n.amount)}</span> {n.unit} {n.name}
              </li>
            );
          })}
          {recipe.ingredients.length > shown && (
            <li className="text-sm text-stone-500">ועוד {recipe.ingredients.length - shown}…</li>
          )}
        </ul>
      )}
      {!compact && recipe.steps[0] && (
        <p className="mt-3 line-clamp-2 text-sm text-stone-600">
          <strong>שלב 1:</strong> {recipe.steps[0].instruction}
        </p>
      )}
    </section>
  );
}
