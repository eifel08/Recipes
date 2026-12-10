import { Suspense } from "react";
import EditRecipe from "@/components/EditRecipe";

/** /edit/?id=<id> */
export default function EditRecipePage() {
  return (
    <Suspense fallback={<p className="py-10 text-center text-stone-400">טוען…</p>}>
      <EditRecipe />
    </Suspense>
  );
}
