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
| `GEMINI_MODEL` | no | Tried first; then `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.0-flash` (only those `models.list()` confirms for your key) |
| `ENABLE_MODELS_DIAGNOSTICS` | no | Set to `1` to expose `/api/models` in production (it is always on in `npm run dev`) |

`.env.local` is git-ignored (`.env*` in `.gitignore`).

## Phase 1 features

- **Add recipe** (`/add`): take a photo / pick up to 4 images, or paste text / upload `.txt`. Gemini returns `{ title, ingredients[{name, amount, unit}], steps[{stepNumber, instruction, durationInMinutes}] }`; you review and edit before saving. Manual entry also works without AI.
- **Cooking view** (`/recipes/[id]`): large high-contrast text with size control, screen wake lock, tappable ingredients and steps, and a "Start timer (X min)" button on steps that mention a time.
- **Timers**: a floating bar on every page with several timers running at once, pause/resume/+1 min, custom timers, and a repeating beep (plus vibration) until you stop it. Timers survive a page reload.
- **Shopping list** (`/shopping`): select recipes in the library to merge their ingredients. Same ingredient + unit (Hebrew/English unit aliases are normalized) are summed, including fractions. Items are checkable and you can add, share or copy them.
- **Persistence**: recipes, the shopping list and timers live in `localStorage`.

## Troubleshooting Gemini

Open http://localhost:3000/api/models (add `?refresh=1` to re-list) to see which models your key can use and the exact order `/api/parse-recipe` will try them in. Server logs prefixed `[gemini]` show every attempt, retry and fallback.

## Structure

```
src/app/page.tsx                    Recipe library + multi-select
src/app/add/page.tsx                Ingestion (image / text) + review
src/app/recipes/[id]/CookingView.tsx Cooking mode
src/app/recipes/[id]/edit/          Edit a saved recipe
src/app/shopping/page.tsx           Shopping list
src/app/api/parse-recipe/route.ts   Gemini parsing (structured JSON output)
src/lib/gemini.ts                   Model discovery (models.list), retries, fallback, Hebrew errors
src/app/api/models/route.ts         Diagnostics: available models + the fallback chain in use
src/components/TimerDrawer.tsx      Floating multi-timer drawer
src/lib/types.ts                    Shared TypeScript interfaces
src/lib/shopping.ts                 Ingredient aggregation
src/lib/store.ts, recipes.ts, timers.ts  localStorage stores
```

Note: `amount` is a string so values like `1/2`, `2-3` or `קורט` are kept as written; numeric ones are summed when building the shopping list.
