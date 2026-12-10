# Recipes · מתכונים

A mobile-first, Hebrew (RTL) recipe **PWA** that runs entirely in the browser: no server and no database.
Scan, paste or import a recipe from a link (with Claude, Gemini or OpenAI), cook it step by step with timers, and build a smart shopping list.
Built with Next.js (App Router, static export), TypeScript, Tailwind CSS, `@google/genai` and plain `fetch` for Anthropic and OpenAI.

## Features

- **Add a recipe** (`/add/`): photo or camera (up to 4 images), pasted text or a `.txt` file, or a **link** (see below). The AI returns structured JSON that you review before saving. You can also type a recipe in by hand.
- **Import from a link ("🔗 קישור")**: paste the address of any recipe page (in any language; the result is in Hebrew). The page is downloaded in the browser through [Jina Reader](https://jina.ai/reader/) (`https://r.jina.ai/<url>`, clean Markdown). If that fails or hits a bot wall, it falls back to [AllOrigins](https://allorigins.win/) (`https://api.allorigins.win/raw?url=…`); the raw HTML's schema.org `Recipe` JSON-LD is used when present, otherwise the HTML is turned into text. The text then goes to the active AI provider. Pages behind a login can't be read: the error message suggests pasting the text or uploading a screenshot instead. The saved recipe links back to its source. See `src/lib/urlImport.ts`.
- **Amounts are normalized**: Hebrew number words become numbers (`חצי` → `1/2`, `שניים וחצי` → `2 1/2`). A unit written inside the amount is split out (`כוס וחצי` → `1 1/2` + `כוס`). A missing amount defaults to `1`.
- **Timers come from the step text**: no separate duration field. Every time a step mentions is detected and highlighted, and it gets its own one-tap timer button. Examples: "לאפות כ-25 דקות", "חצי שעה", "שעה וחצי", "שלושים שניות", "שעה ו-20 דקות", "20-25 דקות". This works the same for recipes parsed by the AI and for ones you type or edit, and the editor previews the timers it found. See `src/lib/durations.ts`.
- **Recipe page** (`/recipe/?id=…`): large text, screen wake lock, highlighted times and a timer button for each one.
- **"הכן" guided mode** (`/recipe/?id=…&mode=prepare`):
  1. Ingredient checklist.
  2. One step at a time, with next/previous buttons and progress. When the current step mentions a time, it shows a large "start timer" button for each time, and the countdown appears right on the step.

  Progress survives a refresh.
- **Timers**: several at once, with a sound and vibration alarm; they persist across reloads. A small round ⏱ button in the header, next to ⚙️, opens the timers panel. While a timer runs, the button shows the time left inside a progress ring (plus a count when there are several), and it pulses red with 🔔 when one finishes; a ringing timer also opens the panel by itself.
- **Share a recipe ("שיתוף מתכון")**: 📤 on the recipe page or on a library card, or select several recipes and tap "📤 שיתוף". The share sheet offers **שתף בווטסאפ** (`wa.me` with a Hebrew message), **העתק קישור** and, on phones, the system share sheet. There's no server: the recipe itself (title, ingredients, steps, source link) is compressed (deflate) and base64url-encoded into the link's hash, `https://<host>/<base>/#share=…`, so it works on any static host and never 404s. A typical recipe makes a link of about 300 characters. Opening the link shows a preview with **"הוסף לספר המתכונים"**; it saves into the recipient's own book (marked as a copy if the title already exists). Links are validated as untrusted input (size limits, types, only `http(s)` source links), and broken or truncated links show a clear Hebrew message. See `src/lib/share.ts`.
- **Shopping list** (`/shopping/`): "הוסף מתכון לרשימה" lets you pick recipes, then for each ingredient:
  - mark **"יש לי הכל"** to skip it, or
  - use **"יש לי חלק"** to enter how much you already have (`חצי`, `1/2`, `0.5`, `2 1/2`, or with a unit, `חצי ליטר`). Only what's missing is added. For example, 2 ליטר − חצי → 1½ ליטר.

  Quantities merge with what's already on the list. Items already on the list also have a "יש לי חלק" action: it reduces the amount, or removes the item when you have enough. A ביטול (undo) button reverses it.
- **Settings (⚙️)**: choose the AI provider (**Claude**, **Gemini** — marked "חינם" since Google AI Studio has a free API tier — or **OpenAI**), and add, test, replace or remove a key for each one (you can keep keys for several and switch). Testing lists models only, so it costs nothing. Each provider has an optional preferred model. When no key is saved, the app asks for one on startup; you can skip.
- **PWA**: installable on Android, desktop and iOS (an "התקן אפליקציה" button, with instructions on iOS). Works offline: the service worker precaches the whole app.

### AI providers (in the browser)

You need an **API key**, not a chat subscription: Claude Pro, ChatGPT Plus and Gemini Advanced do not include API access. Keys come from:

| Provider | Get a key | Default models (in order) | Notes |
| --- | --- | --- | --- |
| Claude (Anthropic) | [Anthropic Console](https://console.anthropic.com/settings/keys) | `claude-sonnet-5-5` → `claude-haiku-5-5` → `claude-sonnet-4-5` → `claude-haiku-4-5` | Pay-as-you-go credits |
| Gemini (Google) | [Google AI Studio](https://aistudio.google.com/apikey) | live discovery, see below | Has a free tier |
| OpenAI | [OpenAI Platform](https://platform.openai.com/api-keys) | `gpt-4o-mini` → `gpt-4o` | Pay-as-you-go credits |

`src/lib/ai.ts` is the single entry point (`generateStructured`, `testProvider`, Hebrew `userFacingError`). Every call goes straight from the browser to the provider:
- **Claude** (`src/lib/providers/claude.ts`): `POST https://api.anthropic.com/v1/messages` with `x-api-key`, `anthropic-version` and `anthropic-dangerous-direct-browser-access: true` (Anthropic's opt-in for CORS calls with a user's own key). Structured output is a forced tool call whose `input_schema` is the recipe schema. Images go as base64 image blocks.
- **OpenAI** (`src/lib/providers/openai.ts`): `POST https://api.openai.com/v1/chat/completions` with `response_format: json_schema` (strict). Images go as data URLs.
- Both share `src/lib/providers/retry.ts`: 429/5xx/529/network errors are retried with exponential backoff (2 attempts per model, 3 on the last), a missing model falls through to the next one, and key, credit and request errors stop at once with a specific Hebrew message.
- HEIC photos that the browser can't convert are only accepted by Gemini; the others ask for a JPEG or a screenshot.

Settings were stored as `settings:v1` (Gemini only) before; they are migrated to `ai-settings:v2` automatically.

#### Gemini

`src/lib/gemini.ts` calls Gemini with `@google/genai`:
- **Model discovery**: `models.list()` (cached for an hour) keeps only models that support `generateContent`.
- **Fallback chain**: preferred model (Settings), then `gemini-3.8-flash` → `gemini-4-hydrogen` → `gemini-2.5-flash` → `gemini-2.5-flash-lite` → `gemini-2.0-flash`, plus a few other "flash" models it discovers.
- **Retries**: 503, 5xx, network errors and per-minute 429s are retried with exponential backoff (2 attempts per model, 3 on the last one).
- **404 handling**: a model that returns 404 is skipped for 30 minutes.
- **Errors**: each failure shows a specific Hebrew message.

> **About API keys:** they are stored in `localStorage` on the user's device and sent only to the chosen provider (`api.anthropic.com`, `generativelanguage.googleapis.com` or `api.openai.com`). Anyone using the device's browser can read them. Use keys with a spending limit; a Gemini key can also be restricted in the [Google Cloud console](https://console.cloud.google.com/apis/credentials) to your site's domain (HTTP referrer restriction). Link import sends the page **URL** (never a key) to Jina Reader / AllOrigins.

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
src/lib/ai.ts                  Unified AI service: provider dispatch, key test, Hebrew errors
src/lib/providers/             claude.ts, openai.ts, retry.ts (backoff + model fallback), meta.ts (models, key links)
src/lib/gemini.ts              Gemini: model discovery, retries, fallback chain
src/lib/parseRecipe.ts         Schema + prompts (photo/text, web page → Hebrew) + response normalization
src/lib/urlImport.ts           Link import: Jina Reader → AllOrigins, JSON-LD Recipe, HTML → text
src/lib/share.ts               Share links: compact payload, deflate + base64url, validation, WhatsApp message
src/lib/durations.ts           Detects durations in step text (Hebrew number words, fractions, ranges…)
src/lib/amounts.ts             Hebrew number words, fractions, default "1"
src/lib/shopping.ts            Units, ingredient normalization, aggregation & merging
src/lib/install.ts             beforeinstallprompt / iOS detection / standalone detection
src/lib/store.ts, recipes.ts, settings.ts, timers.ts   localStorage-backed stores
public/sw.js                   Service worker (precache list injected by scripts/generate-sw-precache.mjs)
public/icons/                  App icons (SVG source + PNG / maskable / apple-touch)
tests/durations.test.mjs       Duration-detection test cases (positive and look-alike negatives)
tests/shopping.test.mjs        "Have at home" quantity math
tests/providers.test.mjs       Claude / OpenAI adapters and retry loop (fetch mocked)
tests/urlImport.test.mjs       Link import: URL handling, JSON-LD, HTML → text, fallback order
tests/share.test.mjs           Share links: round trip, malformed / truncated / oversized payloads
```
