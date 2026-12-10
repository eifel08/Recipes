"use client";

import { createLocalStore } from "./store";
import { newId } from "./id";
import type { ParsedRecipe, Recipe, ShoppingList } from "./types";

const EMPTY_RECIPES: Recipe[] = [];
const EMPTY_LIST: ShoppingList = { recipeIds: [], items: [], updatedAt: 0 };

export const recipesStore = createLocalStore<Recipe[]>("recipes:v1", EMPTY_RECIPES);
export const shoppingStore = createLocalStore<ShoppingList>("shopping-list:v1", EMPTY_LIST);

export function useRecipes() {
  return recipesStore.useValue();
}

export function useRecipe(id: string) {
  return recipesStore.useValue().find((r) => r.id === id);
}

export function addRecipe(parsed: ParsedRecipe, source: Recipe["source"], sourceUrl?: string): Recipe {
  const now = Date.now();
  const recipe: Recipe = { ...parsed, id: newId(), createdAt: now, updatedAt: now, source, ...(sourceUrl ? { sourceUrl } : {}) };
  recipesStore.set((prev) => [recipe, ...prev]);
  return recipe;
}

export function updateRecipe(id: string, parsed: ParsedRecipe) {
  recipesStore.set((prev) =>
    prev.map((r) => (r.id === id ? { ...r, ...parsed, updatedAt: Date.now() } : r)),
  );
}

export function deleteRecipe(id: string) {
  recipesStore.set((prev) => prev.filter((r) => r.id !== id));
}
