"use client";

import { useEffect, useId, useRef } from "react";

/** Accessible bottom-sheet style dialog (centered on wide screens). Closes on Escape / backdrop. */
export default function Modal({
  title,
  onClose,
  children,
  dismissible = true,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  dismissible?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  // Callers often pass an inline `onClose` (a new function every render). Keep the latest
  // one in a ref so the mount effect below never re-runs: re-running it moved focus back to
  // the first control on every keystroke, which scrolled lists to the top and stole focus.
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  });

  // Mount only: initial focus, Escape to close, lock page scroll; undone on unmount.
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const first = panelRef.current?.querySelector<HTMLElement>("input, textarea, button:not([data-close])");
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissibleRef.current) onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissible) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-2xl font-bold">
            {title}
          </h2>
          {dismissible && (
            <button
              data-close
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-full text-xl text-stone-500 hover:bg-stone-100"
              aria-label="סגירה"
            >
              ✕
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
