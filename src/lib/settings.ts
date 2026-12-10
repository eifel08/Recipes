"use client";

import { useMemo } from "react";
import { createLocalStore } from "./store";
import { PROVIDER_ORDER, type Provider } from "./providers/meta";

export type { Provider };

export interface AiSettings {
  /** The provider used for recipe parsing. */
  provider: Provider;
  /** The user's own API keys, per provider. Stored only in this browser's localStorage. */
  keys: Record<Provider, string>;
  /** Optional model to try first, per provider. Empty = default chain. */
  models: Record<Provider, string>;
}

const EMPTY: Record<Provider, string> = { claude: "", gemini: "", openai: "" };
const DEFAULTS: AiSettings = { provider: "claude", keys: { ...EMPTY }, models: { ...EMPTY } };

const KEY = "ai-settings:v2";
const LEGACY_KEY = "settings:v1";

/** Moves a v1 (Gemini-only) settings object into the v2 shape. Runs once, in the browser. */
function migrate() {
  if (typeof window === "undefined") return;
  try {
    if (localStorage.getItem(KEY) != null) return;
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw == null) return;
    const old = JSON.parse(raw) as { apiKey?: string; model?: string };
    const next: AiSettings = {
      provider: old.apiKey ? "gemini" : "claude",
      keys: { ...EMPTY, gemini: old.apiKey ?? "" },
      models: { ...EMPTY, gemini: old.model ?? "" },
    };
    localStorage.setItem(KEY, JSON.stringify(next));
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // Corrupt legacy value: ignore.
  }
}
migrate();

export const settingsStore = createLocalStore<AiSettings>(KEY, DEFAULTS);

/** Fills in fields missing from older/partial stored values. */
function complete(s: Partial<AiSettings> | undefined): AiSettings {
  const provider = s?.provider && PROVIDER_ORDER.includes(s.provider) ? s.provider : DEFAULTS.provider;
  return { provider, keys: { ...EMPTY, ...s?.keys }, models: { ...EMPTY, ...s?.models } };
}

export function useSettings(): AiSettings {
  const raw = settingsStore.useValue();
  return useMemo(() => complete(raw), [raw]);
}

export function getSettings(): AiSettings {
  return complete(settingsStore.get());
}

export function setProvider(provider: Provider) {
  settingsStore.set((prev) => ({ ...complete(prev), provider }));
}

export function saveKey(provider: Provider, key: string, makeActive = true) {
  settingsStore.set((prev) => {
    const s = complete(prev);
    return { ...s, provider: makeActive ? provider : s.provider, keys: { ...s.keys, [provider]: key.trim() } };
  });
}

export function saveModel(provider: Provider, model: string) {
  settingsStore.set((prev) => {
    const s = complete(prev);
    return { ...s, models: { ...s.models, [provider]: model.trim() } };
  });
}

/** True if any provider has a key (used to decide whether to show onboarding). */
export function hasAnyKey(s: AiSettings): boolean {
  return PROVIDER_ORDER.some((p) => s.keys[p]);
}

export function maskKey(key: string): string {
  if (!key) return "";
  return key.length <= 8 ? "••••" : `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
}
