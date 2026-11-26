import type { MetadataRoute } from "next";

import { THEME_COLORS } from "@/components/theme/theme";

// Served at /manifest.webmanifest. The icons are static files in public/ (paths with a dot skip
// the auth proxy, so they load before sign-in too); they were rendered once with next/og.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TLI Training",
    short_name: "TLI",
    description: "Leadership training for Toastmasters club officers and district leaders.",
    id: "/dashboard",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: THEME_COLORS.light,
    theme_color: THEME_COLORS.light,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
