"use client";

import { useEffect } from "react";

import { themeInitScript } from "@/components/theme/theme";
import "./globals.css";

/**
 * Replaces the root layout when it fails, so it brings its own <html>, <body>, styles and theme.
 * Kept to plain elements: anything that depends on the root layout's providers could fail too.
 */
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // The digest matches the full error in the server log (production hides the message).
    console.error(`Root layout failed (digest ${error.digest ?? "none"})`, error);
  }, [error]);

  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <title>Something went wrong | TLI Training</title>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string from theme.ts */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full antialiased">
        <main className="flex min-h-dvh items-center justify-center px-4 py-10">
          <div role="alert" className="max-w-md space-y-4 text-center">
            <p className="text-sm font-medium text-muted-foreground">TLI Training</p>
            <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
            <p className="text-muted-foreground">
              The site couldn&apos;t load. Try again, or come back in a few minutes.
            </p>
            {error.digest ? (
              <p className="text-xs text-muted-foreground">
                Reference for support: <code className="font-mono">{error.digest}</code>
              </p>
            ) : null}
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => unstable_retry()}
                className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                Try again
              </button>
              {/* A full page load, not a client navigation: the app's router may be what broke. */}
              <a
                href="/"
                className="inline-flex min-h-11 items-center rounded-lg border bg-background px-4 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                Home
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
