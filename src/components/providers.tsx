"use client";

import { SessionProvider } from "next-auth/react";

import { ThemeSync } from "@/components/theme/theme-sync";
// Side effect: Zod without its eval probe in the browser (see the file).
import "@/lib/zod-browser";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <ThemeSync />
      {children}
    </SessionProvider>
  );
}
