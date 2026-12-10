"use client";

import { useEffect } from "react";
import { BASE_PATH } from "@/lib/ui";

/** Registers the offline service worker (production builds only, to keep dev reloads fresh). */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/` }).catch((err) => {
      console.warn("Service worker registration failed", err);
    });
  }, []);
  return null;
}
