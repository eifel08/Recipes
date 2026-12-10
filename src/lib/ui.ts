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

/** Whether the timers panel (opened from the header's timer button) is open. */
let timersOpen = false;
const timerListeners = new Set<() => void>();
export function setTimersOpen(open: boolean | ((prev: boolean) => boolean)) {
  timersOpen = typeof open === "function" ? open(timersOpen) : open;
  timerListeners.forEach((l) => l());
}
export function useTimersOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      timerListeners.add(l);
      return () => timerListeners.delete(l);
    },
    () => timersOpen,
    () => false,
  );
}
