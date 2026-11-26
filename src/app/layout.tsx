import type { Metadata, Viewport } from "next";

import { Providers } from "@/components/providers";
import { THEME_COLORS, themeInitScript } from "@/components/theme/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "TLI Training | Toastmasters Leadership Institute",
  description: "Leadership training for Toastmasters club officers and district leaders.",
  applicationName: "TLI Training",
  appleWebApp: { title: "TLI Training", capable: true, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The inline script adds the `dark` class before React hydrates, hence the warning switch.
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        {/* Applies the saved or system theme before first paint, so reloads don't flash. */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string from theme.ts */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
