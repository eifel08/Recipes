import type { Metadata, Viewport } from "next";
import { Heebo } from "next/font/google";
import AppHeader from "@/components/AppHeader";
import BottomNav from "@/components/BottomNav";
import GlobalModals from "@/components/GlobalModals";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import SharedRecipeImporter from "@/components/SharedRecipeImporter";
import TimerDrawer from "@/components/TimerDrawer";
import { INSTALL_CAPTURE_SCRIPT } from "@/lib/install";
import "./globals.css";

const heebo = Heebo({
  variable: "--font-heebo",
  subsets: ["hebrew", "latin"],
});

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const metadata: Metadata = {
  title: "מתכונים",
  description: "ספר המתכונים שלי — סריקה, בישול עם טיימרים ורשימת קניות",
  applicationName: "מתכונים",
  appleWebApp: { capable: true, title: "מתכונים", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: `${base}/icons/icon.svg`, type: "image/svg+xml" },
      { url: `${base}/icons/icon-192.png`, sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: `${base}/icons/apple-touch-icon.png`, sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#d97706",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="he" dir="rtl" className={`${heebo.variable} h-full antialiased`}>
      <head>
        {/* Capture the install prompt before React loads, so the install button can use it. */}
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CAPTURE_SCRIPT }} />
      </head>
      <body className="min-h-full bg-stone-50 text-stone-900">
        <AppHeader />
        <main className="mx-auto max-w-2xl px-4 pt-4 pb-28">{children}</main>
        <TimerDrawer />
        <BottomNav />
        <GlobalModals />
        <SharedRecipeImporter />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
