"use client";

import { createLocalStore } from "./store";
import { newId } from "./id";
import type { Timer } from "./types";

const EMPTY: Timer[] = [];
export const timersStore = createLocalStore<Timer[]>("timers:v1", EMPTY);

export function useTimers() {
  return timersStore.useValue();
}

export function startTimer(label: string, durationMs: number) {
  if (!(durationMs > 0)) return;
  unlockAudio();
  const timer: Timer = {
    id: newId(),
    label,
    durationMs,
    endsAt: Date.now() + durationMs,
    remainingMs: durationMs,
    finished: false,
  };
  timersStore.set((prev) => [...prev, timer]);
}

export function remainingOf(t: Timer, now: number): number {
  if (t.finished) return 0;
  return t.endsAt == null ? t.remainingMs : Math.max(0, t.endsAt - now);
}

export function pauseTimer(id: string) {
  const now = Date.now();
  timersStore.set((prev) =>
    prev.map((t) => (t.id === id && t.endsAt != null ? { ...t, remainingMs: Math.max(0, t.endsAt - now), endsAt: null } : t)),
  );
}

export function resumeTimer(id: string) {
  unlockAudio();
  const now = Date.now();
  timersStore.set((prev) =>
    prev.map((t) => (t.id === id && t.endsAt == null && !t.finished ? { ...t, endsAt: now + t.remainingMs } : t)),
  );
}

export function addTime(id: string, ms: number) {
  const now = Date.now();
  timersStore.set((prev) =>
    prev.map((t) => {
      if (t.id !== id) return t;
      if (t.finished) return { ...t, finished: false, endsAt: now + ms, remainingMs: ms, durationMs: t.durationMs + ms };
      if (t.endsAt == null) return { ...t, remainingMs: t.remainingMs + ms, durationMs: t.durationMs + ms };
      return { ...t, endsAt: t.endsAt + ms, durationMs: t.durationMs + ms };
    }),
  );
}

export function removeTimer(id: string) {
  timersStore.set((prev) => prev.filter((t) => t.id !== id));
}

export function markFinished(ids: string[]) {
  timersStore.set((prev) => prev.map((t) => (ids.includes(t.id) ? { ...t, finished: true, endsAt: null, remainingMs: 0 } : t)));
}

export function formatMs(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/* ---------- Audible alarm (Web Audio, no asset files needed) ---------- */

let audioCtx: AudioContext | null = null;

/** Browsers only allow audio after a user gesture: call this from tap handlers. */
export function unlockAudio() {
  if (typeof window === "undefined") return;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") void audioCtx.resume();
  } catch {
    /* audio unsupported */
  }
}

/** Plays one short three-beep burst. */
export function beep() {
  if (!audioCtx) unlockAudio();
  const ctx = audioCtx;
  if (!ctx) return;
  const start = ctx.currentTime;
  for (let i = 0; i < 3; i++) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.value = 880;
    const t = start + i * 0.25;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  }
}
