"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import CookingView from "@/components/CookingView";
import PrepareMode from "@/components/PrepareMode";
import { useRecipe } from "@/lib/recipes";
import { useHydrated } from "@/lib/store";

/** /recipe/?id=…  → overview;  /recipe/?id=…&mode=prepare → guided "הכן" mode. */
export default function RecipeScreen() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const mode = params.get("mode");
  const hydrated = useHydrated();
  const recipe = useRecipe(id);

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
  // key: reset local state when switching recipes.
  return mode === "prepare" ? <PrepareMode key={recipe.id} recipe={recipe} /> : <CookingView key={recipe.id} recipe={recipe} />;
}
