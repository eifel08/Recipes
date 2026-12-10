"use client";

import { useRouter, useSearchParams } from "next/navigation";
import RecipeEditor from "@/components/RecipeEditor";
import { updateRecipe, useRecipe } from "@/lib/recipes";
import { useHydrated } from "@/lib/store";

export default function EditRecipe() {
  const router = useRouter();
  const id = useSearchParams().get("id") ?? "";
  const hydrated = useHydrated();
  const recipe = useRecipe(id);

  if (!hydrated) return null;
  if (!recipe) return <p className="py-10 text-center text-stone-500">המתכון לא נמצא.</p>;

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">עריכת מתכון</h1>
      <RecipeEditor
        initial={recipe}
        submitLabel="שמירת שינויים"
        onCancel={() => router.back()}
        onSubmit={(r) => {
          updateRecipe(id, r);
          router.push(`/recipe/?id=${encodeURIComponent(id)}`);
        }}
      />
    </div>
  );
}
