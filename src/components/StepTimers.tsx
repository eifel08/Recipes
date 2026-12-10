"use client";

import { Fragment, useEffect, useState } from "react";
import { detectDurations, type DetectedDuration } from "@/lib/durations";
import { formatMs, remainingOf, startTimer, useTimers } from "@/lib/timers";
import type { Recipe, Step } from "@/lib/types";

/** Timer label for a step's duration. With several durations in one step, the duration is appended. */
export function stepTimerLabel(recipe: Recipe, step: Step, d: DetectedDuration, count: number): string {
  const base = `${recipe.title} · שלב ${step.stepNumber}`;
  return count > 1 ? `${base} · ${d.label}` : base;
}

/** Step text with detected durations highlighted (the text itself stays the source of truth). */
export function StepText({ text, className = "" }: { text: string; className?: string }) {
  const durations = detectDurations(text);
  if (durations.length === 0) return <span className={className}>{text}</span>;
  const parts: React.ReactNode[] = [];
  let pos = 0;
  durations.forEach((d, i) => {
    parts.push(<Fragment key={`t${i}`}>{text.slice(pos, d.index)}</Fragment>);
    parts.push(
      <mark key={`d${i}`} className="rounded bg-amber-300/40 px-0.5 font-bold text-inherit">
        {d.text}
      </mark>,
    );
    pos = d.index + d.text.length;
  });
  parts.push(<Fragment key="end">{text.slice(pos)}</Fragment>);
  return <span className={className}>{parts}</span>;
}

/** Re-renders every 500 ms while `active`; returns the current time (null before the first tick). */
function useNow(active: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

/**
 * One timer button per duration detected in the step text. While a step timer runs,
 * its button shows the live countdown (the timer itself lives in the global timer bar,
 * so it survives navigation, refresh and screen lock).
 */
export default function StepTimers({
  recipe,
  step,
  size = "normal",
  emphasize = false,
}: {
  recipe: Recipe;
  step: Step;
  size?: "normal" | "large";
  emphasize?: boolean;
}) {
  const timers = useTimers();
  const durations = detectDurations(step.instruction);
  const labels = durations.map((d) => stepTimerLabel(recipe, step, d, durations.length));
  const running = labels.map((l) => timers.find((t) => t.label === l));
  const now = useNow(running.some((t) => t && t.endsAt != null));

  if (durations.length === 0) return null;
  const large = size === "large";

  return (
    <div className={`flex flex-wrap gap-2 ${large ? "flex-col" : ""}`}>
      {durations.map((d, i) => {
        const t = running[i];
        const isRunning = Boolean(t && !t.finished);
        const content = t?.finished ? (
          <>⏰ הזמן נגמר — {d.label}</>
        ) : isRunning ? (
          <>
            ⏱ <span className="num tabular-nums">{now != null ? formatMs(remainingOf(t!, now)) : "…"}</span>
            {t!.endsAt == null && <span className="text-sm font-semibold"> (מושהה)</span>}
            {durations.length > 1 && <span className="text-sm font-semibold opacity-80"> · {d.label}</span>}
          </>
        ) : (
          <>
            ⏱ הפעל טיימר · {d.label}
            {d.maxSeconds > d.seconds && <span className="block text-sm font-semibold opacity-80">בדקו כבר אחרי {formatShort(d.seconds)}</span>}
          </>
        );
        const cls = large
          ? `w-full rounded-xl py-4 text-2xl font-extrabold ${
              t?.finished ? "bg-red-500 text-white" : isRunning ? "bg-emerald-500/20 text-emerald-100 ring-2 ring-emerald-400" : "bg-amber-500 text-stone-900 active:scale-[0.99]"
            }`
          : `rounded-xl px-4 py-3 text-lg font-bold ${
              t?.finished ? "bg-red-100 text-red-800" : isRunning ? "bg-emerald-100 text-emerald-800" : emphasize ? "bg-amber-500 text-stone-900" : "bg-amber-100 text-amber-900"
            }`;
        return (
          <button
            key={i}
            onClick={() => {
              if (!isRunning) startTimer(labels[i], d.seconds * 1000);
            }}
            disabled={isRunning}
            aria-label={isRunning ? `טיימר פועל: ${d.label}` : `הפעלת טיימר ל-${d.label}`}
            className={`${cls} disabled:cursor-default`}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}

function formatShort(seconds: number): string {
  return seconds % 60 === 0 && seconds < 3600 ? `${seconds / 60} דק׳` : formatMs(seconds * 1000);
}

/** Number of steps whose text mentions a duration. */
export function countTimedSteps(steps: Step[]): number {
  return steps.filter((s) => detectDurations(s.instruction).length > 0).length;
}
