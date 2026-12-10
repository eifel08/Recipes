import { Suspense } from "react";
import EditRecipe from "./EditRecipe";

export default function EditRecipePage({ params }: PageProps<"/recipes/[id]/edit">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-stone-400">טוען…</p>}>
      {params.then(({ id }) => (
        <EditRecipe id={id} />
      ))}
    </Suspense>
  );
}
