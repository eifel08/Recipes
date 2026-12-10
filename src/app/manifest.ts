import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: `${base}/`,
    name: "מתכונים — ספר המתכונים שלי",
    short_name: "מתכונים",
    description: "סריקת מתכונים, בישול שלב אחר שלב עם טיימרים ורשימת קניות חכמה",
    lang: "he",
    dir: "rtl",
    start_url: `${base}/`,
    scope: `${base}/`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#fafaf9",
    theme_color: "#d97706",
    categories: ["food", "lifestyle"],
    icons: [
      { src: `${base}/icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${base}/icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${base}/icons/maskable-192.png`, sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: `${base}/icons/maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: `${base}/icons/icon.svg`, sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "הוספת מתכון", url: `${base}/add/` },
      { name: "רשימת קניות", url: `${base}/shopping/` },
    ],
  };
}
