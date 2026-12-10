"use client";

import { useSyncExternalStore } from "react";

/**
 * A tiny localStorage-backed store usable with useSyncExternalStore.
 * The server snapshot is always the initial value, so SSR and the first
 * client render agree; the stored value appears right after hydration.
 * Changes made in another tab are picked up through the `storage` event.
 */
export function createLocalStore<T>(key: string, initial: T) {
  const listeners = new Set<() => void>();
  let cachedRaw: string | null | undefined;
  let cachedValue: T = initial;

  function read(): T {
    if (typeof window === "undefined") return initial;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      return cachedValue;
    }
    if (raw === cachedRaw) return cachedValue;
    cachedRaw = raw;
    try {
      cachedValue = raw == null ? initial : (JSON.parse(raw) as T);
    } catch {
      cachedValue = initial;
    }
    return cachedValue;
  }

  function set(next: T | ((prev: T) => T)) {
    const value = typeof next === "function" ? (next as (p: T) => T)(read()) : next;
    const raw = JSON.stringify(value);
    try {
      window.localStorage.setItem(key, raw);
    } catch (err) {
      console.error(`Could not save "${key}" to localStorage`, err);
    }
    cachedRaw = raw;
    cachedValue = value;
    listeners.forEach((l) => l());
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  function useValue(): T {
    return useSyncExternalStore(subscribe, read, () => initial);
  }

  return { get: read, set, subscribe, useValue };
}

/** True once the component has hydrated on the client (store values are real). */
const noopSubscribe = () => () => {};
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
