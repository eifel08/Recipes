import { Suspense } from "react";
import CookingView from "./CookingView";

export default function RecipePage({ params }: PageProps<"/recipes/[id]">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-stone-400">טוען…</p>}>
      {params.then(({ id }) => (
        <CookingView id={id} />
      ))}
    </Suspense>
  );
}
