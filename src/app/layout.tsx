import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Heebo } from "next/font/google";
import BottomNav from "@/components/BottomNav";
import TimerDrawer from "@/components/TimerDrawer";
import "./globals.css";

const heebo = Heebo({
  variable: "--font-heebo",
  subsets: ["hebrew", "latin"],
});

export const metadata: Metadata = {
  title: "מתכונים",
  description: "ספר המתכונים שלי — סריקה, בישול עם טיימרים ורשימת קניות",
  appleWebApp: { capable: true, title: "מתכונים", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fafaf9",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="he" dir="rtl" className={`${heebo.variable} h-full antialiased`}>
      <body className="min-h-full bg-stone-50 text-stone-900">
        <main className="mx-auto max-w-2xl px-4 pt-4 pb-44">{children}</main>
        <TimerDrawer />
        {/* BottomNav reads the URL to highlight the active tab, so it streams in after prerender. */}
        <Suspense fallback={<div className="fixed inset-x-0 bottom-0 h-16 border-t border-stone-200 bg-white" />}>
          <BottomNav />
        </Suspense>
      </body>
    </html>
  );
}
