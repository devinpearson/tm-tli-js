"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";

/** Catches failures in top-level pages and in the section layouts below the root layout. */
export default function RootError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // The digest matches the full error in the server log (production hides the message).
    console.error(`Page failed (digest ${error.digest ?? "none"})`, error);
  }, [error]);

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div role="alert" className="max-w-md space-y-4 text-center">
        <p className="text-sm font-medium text-muted-foreground">TLI Training</p>
        <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="text-muted-foreground">
          This page didn&apos;t load. Try again, or start again from the home page.
        </p>
        {error.digest ? (
          <p className="text-xs text-muted-foreground">
            Reference for support: <code className="font-mono">{error.digest}</code>
          </p>
        ) : null}
        <div className="flex flex-wrap justify-center gap-2">
          <Button className="min-h-11" onClick={() => unstable_retry()}>
            Try again
          </Button>
          <ButtonLink href="/" variant="outline">
            Home
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
