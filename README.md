# Recipes · מתכונים

A mobile-first, Hebrew (RTL) recipe app: scan or paste a recipe, cook from it with one-tap step timers, and build a combined shopping list.
Built with Next.js (App Router), TypeScript, Tailwind CSS, and Google Gemini (`@google/genai`).

## Setup

```bash
npm install
cp .env.example .env.local   # then set GEMINI_API_KEY
npm run dev
```

Open http://localhost:3000 (on a phone on the same network, use your computer's LAN IP and port 3000).

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | yes | Server-side key for `/api/parse-recipe`. Get one at https://aistudio.google.com/apikey |
| `GEMINI_MODEL` | no | Tried first; then `gemini-3.8-flash`, then fallbacks `gemini-4-hydrogen` and `gemini-3.8-flash-lite` |

`.env.local` is git-ignored (`.env*` in `.gitignore`).

## Phase 1 features

- **Add recipe** (`/add`): take a photo / pick up to 4 images, or paste text / upload `.txt`. Gemini returns `{ title, ingredients[{name, amount, unit}], steps[{stepNumber, instruction, durationInMinutes}] }`; you review and edit before saving. Manual entry also works without AI.
- **Cooking view** (`/recipes/[id]`): large high-contrast text with size control, screen wake lock, tappable ingredients and steps, and a "Start timer (X min)" button on steps that mention a time.
- **Timers**: a floating bar on every page with several timers running at once, pause/resume/+1 min, custom timers, and a repeating beep (plus vibration) until you stop it. Timers survive a page reload.
- **Shopping list** (`/shopping`): select recipes in the library to merge their ingredients. Same ingredient + unit (Hebrew/English unit aliases are normalized) are summed, including fractions. Items are checkable and you can add, share or copy them.
- **Persistence**: recipes, the shopping list and timers live in `localStorage`.

## Structure

```
src/app/page.tsx                    Recipe library + multi-select
src/app/add/page.tsx                Ingestion (image / text) + review
src/app/recipes/[id]/CookingView.tsx Cooking mode
src/app/recipes/[id]/edit/          Edit a saved recipe
src/app/shopping/page.tsx           Shopping list
src/app/api/parse-recipe/route.ts   Gemini parsing (structured JSON output)
src/lib/gemini.ts                   Retries (503/429, backoff), model fallback, Hebrew error messages
src/components/TimerDrawer.tsx      Floating multi-timer drawer
src/lib/types.ts                    Shared TypeScript interfaces
src/lib/shopping.ts                 Ingredient aggregation
src/lib/store.ts, recipes.ts, timers.ts  localStorage stores
```

Note: `amount` is a string so values like `1/2`, `2-3` or `קורט` are kept as written; numeric ones are summed when building the shopping list.
