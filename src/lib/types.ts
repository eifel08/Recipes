/** One ingredient line. `amount` is a string so values like "1/2", "2-3" or "קורט" survive intact. */
export interface Ingredient {
  name: string;
  amount: string;
  unit: string;
}

export interface Step {
  stepNumber: number;
  instruction: string;
  /** Waiting/cooking time mentioned in the step, in minutes; null when none. */
  durationInMinutes: number | null;
}

/** The structured shape returned by /api/parse-recipe. */
export interface ParsedRecipe {
  title: string;
  ingredients: Ingredient[];
  steps: Step[];
}

export interface Recipe extends ParsedRecipe {
  id: string;
  createdAt: number;
  updatedAt: number;
  source: "image" | "text" | "manual";
}

export interface ShoppingItem {
  /** Stable key derived from normalized name + unit, used to merge and keep checked state. */
  key: string;
  name: string;
  amount: string;
  unit: string;
  checked: boolean;
  /** Titles of the recipes the item came from (empty for manual items). */
  sources: string[];
  manual?: boolean;
}

export interface ShoppingList {
  recipeIds: string[];
  items: ShoppingItem[];
  updatedAt: number;
}

export interface Timer {
  id: string;
  label: string;
  durationMs: number;
  /** Epoch ms when the timer ends while running; null while paused. */
  endsAt: number | null;
  /** Remaining ms while paused. */
  remainingMs: number;
  finished: boolean;
}

export interface ParseRecipeRequest {
  text?: string;
  images?: { data: string; mimeType: string }[];
}

export type ParseRecipeResponse =
  | { ok: true; recipe: ParsedRecipe }
  | { ok: false; error: string };
