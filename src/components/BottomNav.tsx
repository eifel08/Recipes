"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "המתכונים", icon: "📖" },
  { href: "/add", label: "הוספה", icon: "➕" },
  { href: "/shopping", label: "קניות", icon: "🛒" },
];

export default function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex h-16 max-w-2xl">
        {ITEMS.map((item) => {
          const active = item.href === "/" ? pathname === "/" || pathname.startsWith("/recipe") || pathname.startsWith("/edit") : pathname.startsWith(item.href);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                className={`flex h-full flex-col items-center justify-center gap-0.5 text-sm font-semibold ${
                  active ? "text-amber-700" : "text-stone-500"
                }`}
                aria-current={active ? "page" : undefined}
              >
                <span className="text-xl" aria-hidden>
                  {item.icon}
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
