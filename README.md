# Recipes · מתכונים

A mobile-first, Hebrew (RTL) recipe **PWA** that runs entirely in the browser: no server and no database.
Scan or paste a recipe (Google Gemini), cook it step by step with timers, and build a smart shopping list.
Built with Next.js (App Router, static export), TypeScript, Tailwind CSS and `@google/genai`.

## Features

- **Add a recipe** (`/add/`): photo or camera (up to 4 images) or pasted text or a `.txt` file. Gemini returns structured JSON that you review before saving. You can also type a recipe in by hand.
- **Amounts are normalized**: Hebrew number words become numbers (`חצי` → `1/2`, `שניים וחצי` → `2 1/2`). A unit written inside the amount is split out (`כוס וחצי` → `1 1/2` + `כוס`). A missing amount defaults to `1`.
- **Timers come from the step text**: no separate duration field. Every time a step mentions is detected and highlighted, and it gets its own one-tap timer button. Examples: "לאפות כ-25 דקות", "חצי שעה", "שעה וחצי", "שלושים שניות", "שעה ו-20 דקות", "20-25 דקות". This works the same for recipes parsed by Gemini and for ones you type or edit, and the editor previews the timers it found. See `src/lib/durations.ts`.
- **Recipe page** (`/recipe/?id=…`): large text, screen wake lock, highlighted times and a timer button for each one.
- **"הכן" guided mode** (`/recipe/?id=…&mode=prepare`):
  1. Ingredient checklist.
  2. One step at a time, with next/previous buttons and progress. When the current step mentions a time, it shows a large "start timer" button for each time, and the countdown appears right on the step.

  Progress survives a refresh.
- **Timers**: several at once, in a floating bar, with a sound and vibration alarm. They persist across reloads.
- **Shopping list** (`/shopping/`): "הוסף מתכון לרשימה" lets you pick recipes, then for each ingredient:
  - mark **"יש לי הכל"** to skip it, or
  - use **"יש לי חלק"** to enter how much you already have (`חצי`, `1/2`, `0.5`, `2 1/2`, or with a unit, `חצי ליטר`). Only what's missing is added. For example, 2 ליטר − חצי → 1½ ליטר.

  Quantities merge with what's already on the list. Items already on the list also have a "יש לי חלק" action: it reduces the amount, or removes the item when you have enough. A ביטול (undo) button reverses it.
- **Settings (⚙️)**: add, replace or remove your Gemini API key, test it (it lists the models available to you), and optionally set a preferred model. When no key is saved, the app asks for one on startup; you can skip.
- **PWA**: installable on Android, desktop and iOS (an "התקן אפליקציה" button, with instructions on iOS). Works offline: the service worker precaches the whole app.

### Gemini calls (in the browser)

`src/lib/gemini.ts` calls Gemini directly from the browser using the user's own key:
- **Model discovery**: `models.list()` (cached for an hour) keeps only models that support `generateContent`.
- **Fallback chain**: preferred model (Settings), then `gemini-3.8-flash` → `gemini-4-hydrogen` → `gemini-2.5-flash` → `gemini-2.5-flash-lite` → `gemini-2.0-flash`, plus a few other "flash" models it discovers.
- **Retries**: 503, 5xx, network errors and per-minute 429s are retried with exponential backoff (2 attempts per model, 3 on the last one).
- **404 handling**: a model that returns 404 is skipped for 30 minutes.
- **Errors**: each failure shows a specific Hebrew message.

> **About the API key:** it is stored in `localStorage` on the user's device and sent only to `generativelanguage.googleapis.com`. Anyone using the device's browser can read it. To limit misuse, restrict the key in the [Google Cloud console](https://console.cloud.google.com/apis/credentials) to your site's domain (HTTP referrer restriction).

## Development

```bash
npm install
npm run dev          # http://localhost:3000 (the service worker is disabled in dev)
npm run lint
npm test             # unit tests for Hebrew duration detection (Node's built-in test runner)
```

## Build & host (static)

```bash
npm run build        # writes the static site to out/ and generates out/sw.js
npm run serve        # preview out/ locally at http://localhost:3000
```

`out/` is plain HTML, JS and CSS, so you can upload it to any static host. A PWA needs **HTTPS** (or `localhost`) to install and use the service worker.

### Netlify / Vercel / Cloudflare Pages

Set the build command to `npm run build` and the publish directory to `out`. No environment variables are needed.

### GitHub Pages

A project site is served from a sub-folder (`https://<user>.github.io/<repo>/`), so build with a base path:

```bash
NEXT_PUBLIC_BASE_PATH=/<repo> npm run build
```

`public/.nojekyll` is included so the `_next/` folder is served. To deploy on every push, enable **Settings → Pages → Source: GitHub Actions** and add `.github/workflows/pages.yml`:

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run build
        env:
          NEXT_PUBLIC_BASE_PATH: /${{ github.event.repository.name }}
      - uses: actions/upload-pages-artifact@v3
        with: { path: out }
      - id: deployment
        uses: actions/deploy-pages@v4
```

(Leave `NEXT_PUBLIC_BASE_PATH` out if you use a custom domain or a `<user>.github.io` repository.)

### Local network / phone testing

Run `npm run build && npm run serve`, then open `http://<your-computer-ip>:3000` on your phone. Installing and offline mode need HTTPS, though; use a host above or a tunnel for a full PWA test.

## Structure

```
src/app/                       Static pages: / (library), add/, recipe/, edit/, shopping/, manifest.ts
src/components/                UI: AppHeader, GlobalModals (settings / API-key prompt / install help),
                               CookingView, PrepareMode ("הכן"), AddRecipesToList, TimerDrawer, …
src/lib/gemini.ts              Model discovery, retries, fallback chain, Hebrew errors
src/lib/parseRecipe.ts         Schema + prompt + response normalization
src/lib/durations.ts           Detects durations in step text (Hebrew number words, fractions, ranges…)
src/lib/amounts.ts             Hebrew number words, fractions, default "1"
src/lib/shopping.ts            Units, ingredient normalization, aggregation & merging
src/lib/install.ts             beforeinstallprompt / iOS detection / standalone detection
src/lib/store.ts, recipes.ts, settings.ts, timers.ts   localStorage-backed stores
public/sw.js                   Service worker (precache list injected by scripts/generate-sw-precache.mjs)
public/icons/                  App icons (SVG source + PNG / maskable / apple-touch)
tests/durations.test.mjs       Duration-detection test cases (positive and look-alike negatives)
```
