"use client";

import { createLocalStore } from "./store";

export interface AppSettings {
  /** The user's own Gemini API key. Stored only in this browser's localStorage. */
  apiKey: string;
  /** Optional model to try first (e.g. "gemini-2.5-flash"). Empty = default chain. */
  model: string;
}

const DEFAULTS: AppSettings = { apiKey: "", model: "" };
export const settingsStore = createLocalStore<AppSettings>("settings:v1", DEFAULTS);

export function useSettings() {
  return settingsStore.useValue();
}

export function saveSettings(patch: Partial<AppSettings>) {
  settingsStore.set((prev) => ({ ...prev, ...patch }));
}

export function maskKey(key: string): string {
  if (!key) return "";
  return key.length <= 8 ? "••••" : `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
}
