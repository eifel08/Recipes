import { Suspense } from "react";
import RecipeScreen from "@/components/RecipeScreen";

/** /recipe/?id=<id>[&mode=prepare] — query params keep this a single static page. */
export default function RecipePage() {
  return (
    <Suspense fallback={<p className="py-10 text-center text-stone-400">טוען…</p>}>
      <RecipeScreen />
    </Suspense>
  );
}
