import type { NextConfig } from "next";

/**
 * Fully static export (no server): `npm run build` writes the site to `out/`.
 * Set NEXT_PUBLIC_BASE_PATH when hosting under a sub-folder,
 * e.g. NEXT_PUBLIC_BASE_PATH=/recipes for https://<user>.github.io/recipes/.
 * (Cache Components / Partial Prefetching are not supported with static export.)
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  // /add/ → out/add/index.html: works on any static host (GitHub Pages, Netlify, S3, `npx serve`).
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
