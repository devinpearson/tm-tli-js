"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";

export default function AuthError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // The digest matches the full error in the server log (production hides the message).
    console.error(`Sign-in page failed (digest ${error.digest ?? "none"})`, error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto w-full max-w-md space-y-4 rounded-xl border bg-card p-6">
      <h2 className="text-xl font-semibold tracking-tight">Something went wrong</h2>
      <p className="text-sm text-muted-foreground">
        This page didn&apos;t load. Try again in a moment.
      </p>
      {error.digest ? (
        <p className="text-xs text-muted-foreground">
          Reference for support: <code className="font-mono">{error.digest}</code>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" onClick={() => unstable_retry()}>
          Try again
        </Button>
        <ButtonLink href="/" variant="outline">
          Home
        </ButtonLink>
      </div>
    </div>
  );
}
