/* Recipes — offline service worker.
 * `npm run build` (postbuild: scripts/generate-sw-precache.mjs) replaces the two
 * placeholders below with a content hash and the full list of exported files.
 */
const VERSION = "__SW_VERSION__";
const PRECACHE = /* __SW_PRECACHE__ */ [];

const CACHE = `recipes-${VERSION}`;
const RUNTIME = "recipes-runtime";
// Works both at the domain root and under a sub-path (e.g. GitHub Pages /recipes/).
const BASE = new URL(self.registration.scope).pathname; // always ends with "/"

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // Fetch fresh copies (bypass the HTTP cache) so a new version never mixes old files.
      await cache.addAll(PRECACHE.map((p) => new Request(BASE + p, { cache: "reload" })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("recipes-") && k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function fromCache(request, opts) {
  return (await caches.match(request, { ignoreSearch: true, ...opts })) || undefined;
}

async function networkFirst(request, fallbackPath) {
  try {
    const res = await fetch(request);
    if (res.ok) {
      const copy = res.clone();
      caches.open(RUNTIME).then((c) => c.put(request, copy));
    }
    return res;
  } catch {
    const cached = await fromCache(request);
    if (cached) return cached;
    if (fallbackPath) {
      const shell = await caches.match(BASE + fallbackPath);
      if (shell) return shell;
    }
    throw new Error("offline and not cached");
  }
}

async function cacheFirst(request) {
  const cached = await fromCache(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) {
    const copy = res.clone();
    caches.open(RUNTIME).then((c) => c.put(request, copy));
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Only handle our own files; Gemini API calls etc. go straight to the network.
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;

  if (request.mode === "navigate") {
    // Pages: latest version when online, cached copy offline (query params like ?id= are
    // ignored, so /recipe/?id=… is served from the cached /recipe/). Unknown pages → home.
    event.respondWith(networkFirst(request, ""));
    return;
  }

  if (url.pathname.startsWith(BASE + "_next/static/")) {
    // Content-hashed, immutable assets.
    event.respondWith(cacheFirst(request));
    return;
  }

  // RSC payloads (.txt), manifest, icons: network first, cache fallback.
  event.respondWith(networkFirst(request));
});
