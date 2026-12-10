"use client";

import { useEffect, useState } from "react";
import {
  addTime,
  beep,
  formatMs,
  markFinished,
  pauseTimer,
  remainingOf,
  removeTimer,
  resumeTimer,
  startTimer,
  timersStore,
  unlockAudio,
  useTimers,
} from "@/lib/timers";
import { setTimersOpen, useTimersOpen } from "@/lib/ui";

/**
 * Timers panel, mounted once in the root layout so timers keep running (and alarming)
 * on every page. It drops down below the header when the header's timer button is
 * tapped, and opens by itself while a finished timer is ringing so it can be stopped.
 */
export default function TimerDrawer() {
  const timers = useTimers();
  const open = useTimersOpen();
  const [now, setNow] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const anyRunning = timers.some((t) => t.endsAt != null);
  const ringing = timers.filter((t) => t.finished);

  // Tick while something is running; detect timers that just reached zero.
  useEffect(() => {
    const tick = () => {
      const n = Date.now();
      setNow(n);
      const done = timersStore.get().filter((t) => t.endsAt != null && t.endsAt <= n).map((t) => t.id);
      if (done.length) markFinished(done);
    };
    tick();
    if (!anyRunning) return;
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  // Repeat the alarm until every finished timer is dismissed.
  const isRinging = ringing.length > 0;
  useEffect(() => {
    if (!isRinging) return;
    const ring = () => {
      beep();
      navigator.vibrate?.([300, 150, 300]);
    };
    ring();
    const id = window.setInterval(ring, 1500);
    return () => window.clearInterval(id);
  }, [isRinging]);

  // A ringing timer always shows the panel so it can be stopped.
  const expanded = open || isRinging;

  // Escape closes the panel (unless something is ringing).
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTimersOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [expanded]);

  if (now == null || !expanded) return null;

  const sorted = [...timers].sort((a, b) => remainingOf(a, now) - remainingOf(b, now));
  const close = () => {
    setTimersOpen(false);
    setAdding(false);
  };

  return (
    <>
      {/* Tap outside to close. */}
      <button
        type="button"
        aria-label="סגירת הטיימרים"
        tabIndex={-1}
        onClick={close}
        className="fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] bottom-0 z-30 cursor-default bg-black/20"
      />
      <div
        id="timers-panel"
        role="region"
        aria-label="טיימרים"
        className="fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-40 px-2 pt-2"
      >
        <div className="mx-auto max-h-[70vh] max-w-2xl overflow-y-auto rounded-2xl border border-stone-700 bg-stone-900 p-3 text-white shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-bold">⏱ טיימרים</h2>
            <button onClick={close} className="rounded-lg px-3 py-1 text-stone-300 hover:bg-stone-800" aria-label="סגירה">
              ✕
            </button>
          </div>

          {sorted.length === 0 && !adding && <p className="py-2 text-stone-400">אין טיימרים פעילים.</p>}

          <ul className="space-y-2">
            {sorted.map((t) => {
              const rem = remainingOf(t, now);
              const paused = t.endsAt == null && !t.finished;
              const pct = t.durationMs ? Math.min(100, ((t.durationMs - rem) / t.durationMs) * 100) : 100;
              return (
                <li
                  key={t.id}
                  className={`relative overflow-hidden rounded-xl p-3 ${t.finished ? "animate-pulse bg-red-600" : "bg-stone-800"}`}
                >
                  {!t.finished && (
                    <div className="absolute inset-y-0 right-0 bg-amber-500/20" style={{ width: `${pct}%` }} aria-hidden />
                  )}
                  <div className="relative flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-stone-200">{t.label}</div>
                      <div className="text-3xl font-bold tabular-nums">
                        {t.finished ? "הסתיים!" : <span className="num">{formatMs(rem)}</span>}
                      </div>
                    </div>
                    {t.finished ? (
                      <>
                        <TBtn onClick={() => addTime(t.id, 60_000)}>+1 דק׳</TBtn>
                        <TBtn onClick={() => removeTimer(t.id)} strong>
                          עצור
                        </TBtn>
                      </>
                    ) : (
                      <>
                        <TBtn onClick={() => addTime(t.id, 60_000)}>+1</TBtn>
                        <TBtn onClick={() => (paused ? resumeTimer(t.id) : pauseTimer(t.id))} aria-label={paused ? "המשך" : "השהה"}>
                          {paused ? "▶" : "❚❚"}
                        </TBtn>
                        <TBtn onClick={() => removeTimer(t.id)} aria-label="מחיקה">
                          ✕
                        </TBtn>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {adding ? (
            <CustomTimerForm onDone={() => setAdding(false)} />
          ) : (
            <button
              onClick={() => {
                unlockAudio();
                setAdding(true);
              }}
              className="mt-3 w-full rounded-xl border-2 border-dashed border-stone-600 py-3 text-lg font-semibold text-amber-400 hover:bg-stone-800"
            >
              + טיימר חדש
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** Compact time for the header circle: m:ss under an hour, h:mm above. */
export function compactTime(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Small round timer button for the header, next to ⚙️. Idle it shows ⏱; while a timer runs
 * it shows the next timer's remaining time inside a progress ring; it pulses red when one
 * finishes. A badge counts timers when there is more than one.
 */
export function TimerButton() {
  const timers = useTimers();
  const open = useTimersOpen();
  const [now, setNow] = useState<number | null>(null);
  const anyRunning = timers.some((t) => t.endsAt != null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    if (!anyRunning) return;
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  const ringing = timers.some((t) => t.finished);
  const active = now == null ? [] : timers.filter((t) => !t.finished);
  const next = now == null ? undefined : [...active].sort((a, b) => remainingOf(a, now) - remainingOf(b, now))[0];
  const rem = next && now != null ? remainingOf(next, now) : 0;
  const progress = next && next.durationMs ? Math.min(1, Math.max(0, 1 - rem / next.durationMs)) : 0;
  const paused = next != null && next.endsAt == null;
  const label = ringing
    ? "טיימר הסתיים — פתיחת הטיימרים"
    : next
      ? `טיימרים — ${next.label}: נותרו ${formatMs(rem)}${paused ? " (מושהה)" : ""}`
      : "טיימרים";

  // Ring geometry (viewBox 40×40).
  const R = 17;
  const C = 2 * Math.PI * R;

  return (
    <button
      onClick={() => {
        unlockAudio();
        setTimersOpen((o) => !o);
      }}
      aria-label={label}
      title={label}
      aria-expanded={open}
      aria-controls="timers-panel"
      className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
        ringing
          ? "animate-pulse bg-red-600 text-white"
          : next
            ? "bg-amber-50 text-amber-900"
            : "text-xl hover:bg-stone-200"
      } ${open ? "ring-2 ring-amber-500" : ""}`}
    >
      {ringing ? (
        <span aria-hidden className="text-xl">
          🔔
        </span>
      ) : next ? (
        <>
          <svg viewBox="0 0 40 40" className="absolute inset-0 h-10 w-10 -rotate-90" aria-hidden>
            <circle cx="20" cy="20" r={R} fill="none" strokeWidth="3" className="stroke-amber-200" />
            <circle
              cx="20"
              cy="20"
              r={R}
              fill="none"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * progress}
              className={paused ? "stroke-stone-400" : "stroke-amber-600"}
            />
          </svg>
          <span aria-hidden className={`num relative text-[10px] leading-none font-extrabold tabular-nums ${paused ? "text-stone-500" : ""}`}>
            {compactTime(rem)}
          </span>
        </>
      ) : (
        <span aria-hidden>⏱</span>
      )}
      {timers.length > 1 && (
        <span
          aria-hidden
          className="absolute -top-1 -left-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-stone-900 px-1 text-[10px] font-bold text-white"
        >
          {timers.length}
        </span>
      )}
    </button>
  );
}

function TBtn({ strong, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { strong?: boolean }) {
  return (
    <button
      {...props}
      className={`min-h-12 min-w-12 rounded-xl px-3 text-lg font-bold ${
        strong ? "bg-white text-red-700" : "bg-stone-700 text-white hover:bg-stone-600"
      }`}
    />
  );
}

function CustomTimerForm({ onDone }: { onDone: () => void }) {
  const [label, setLabel] = useState("");
  const [minutes, setMinutes] = useState("10");
  const [seconds, setSeconds] = useState("0");

  const presets = [1, 3, 5, 10, 15, 30, 60];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const ms = ((parseFloat(minutes) || 0) * 60 + (parseFloat(seconds) || 0)) * 1000;
    if (ms <= 0) return;
    startTimer(label.trim() || `טיימר ${formatMs(ms)}`, ms);
    onDone();
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-xl bg-stone-800 p-3">
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button
            type="button"
            key={p}
            onClick={() => {
              startTimer(label.trim() || `${p} דקות`, p * 60_000);
              onDone();
            }}
            className="rounded-lg bg-stone-700 px-3 py-2 font-semibold hover:bg-stone-600"
          >
            {p} דק׳
          </button>
        ))}
      </div>
      <input
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder="שם (לא חובה) — למשל: אורז"
        className="w-full rounded-lg bg-stone-900 px-3 py-3 text-lg placeholder:text-stone-500"
      />
      <div className="flex items-end gap-2">
        <label className="flex-1">
          <span className="text-sm text-stone-400">דקות</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            className="w-full rounded-lg bg-stone-900 px-3 py-3 text-2xl tabular-nums"
          />
        </label>
        <label className="flex-1">
          <span className="text-sm text-stone-400">שניות</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={59}
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
            className="w-full rounded-lg bg-stone-900 px-3 py-3 text-2xl tabular-nums"
          />
        </label>
      </div>
      <div className="flex gap-2">
        <button type="submit" className="flex-1 rounded-xl bg-amber-500 py-3 text-lg font-bold text-stone-900">
          הפעל
        </button>
        <button type="button" onClick={onDone} className="rounded-xl bg-stone-700 px-4 py-3 text-lg">
          ביטול
        </button>
      </div>
    </form>
  );
}
