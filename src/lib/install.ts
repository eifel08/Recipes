"use client";

import { useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    /** Captured by the inline script in the root layout, before React loads. */
    __installPrompt?: BeforeInstallPromptEvent | null;
  }
}

/**
 * Runs inline in <head> so the `beforeinstallprompt` event isn't missed when it
 * fires before hydration. Keep it tiny and dependency-free.
 */
export const INSTALL_CAPTURE_SCRIPT = `
window.__installPrompt = null;
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.__installPrompt = e;
  window.dispatchEvent(new Event('installpromptchange'));
});
window.addEventListener('appinstalled', function () {
  window.__installPrompt = null;
  window.dispatchEvent(new Event('installpromptchange'));
});`;

function subscribe(cb: () => void) {
  const mq = window.matchMedia("(display-mode: standalone)");
  window.addEventListener("installpromptchange", cb);
  mq.addEventListener("change", cb);
  return () => {
    window.removeEventListener("installpromptchange", cb);
    mq.removeEventListener("change", cb);
  };
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIOS(): boolean {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as Mac; detect touch support to tell them apart.
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

type InstallState = "unknown" | "installed" | "prompt" | "manual";
const getState = (): InstallState => (isStandalone() ? "installed" : window.__installPrompt ? "prompt" : "manual");

/**
 * "installed": running as an installed app (hide the button)
 * "prompt": the browser offered a native install prompt (Android Chrome/Edge, desktop Chrome)
 * "manual": no native prompt (iOS Safari, Firefox…) — show instructions instead
 */
export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, getState, () => "unknown");
}

/** Shows the native install prompt. Returns true if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = window.__installPrompt;
  if (!e) return false;
  await e.prompt();
  const { outcome } = await e.userChoice;
  window.__installPrompt = null; // a prompt event can only be used once
  window.dispatchEvent(new Event("installpromptchange"));
  return outcome === "accepted";
}
