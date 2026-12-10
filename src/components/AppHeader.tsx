"use client";

import Link from "next/link";
import { InstallButton } from "@/components/GlobalModals";
import { TimerButton } from "@/components/TimerDrawer";
import { useSettings } from "@/lib/settings";
import { useHydrated } from "@/lib/store";
import { openModal } from "@/lib/ui";

export default function AppHeader() {
  const hydrated = useHydrated();
  const settings = useSettings();
  const apiKey = settings.keys[settings.provider];
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-stone-50/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="mx-auto flex h-14 max-w-2xl items-center justify-between gap-2 px-4">
        <Link href="/" className="flex items-center gap-2 text-xl font-extrabold text-stone-900">
          <span aria-hidden>🍲</span> מתכונים
        </Link>
        <div className="flex items-center gap-2">
          <InstallButton />
          <TimerButton />
          <button
            onClick={() => openModal("settings")}
            className="relative flex h-10 w-10 items-center justify-center rounded-full text-xl hover:bg-stone-200"
            aria-label="הגדרות"
            title="הגדרות"
          >
            ⚙️
            {hydrated && !apiKey && (
              <span className="absolute top-1 right-1 h-2.5 w-2.5 rounded-full bg-red-500" aria-label="חסר מפתח API" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
