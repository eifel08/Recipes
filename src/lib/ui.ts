"use client";

import { useSyncExternalStore } from "react";

/** In-memory UI state shared across the app (which global modal is open). */
type Modal = "settings" | "installHelp" | "apiKeyPrompt" | null;

let modal: Modal = null;
const listeners = new Set<() => void>();

export function openModal(m: Modal) {
  modal = m;
  listeners.forEach((l) => l());
}
export const closeModal = () => openModal(null);

export function useModal(): Modal {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => modal,
    () => null,
  );
}

/** The site's base path (set at build time for hosting under a sub-folder, e.g. GitHub Pages). */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
