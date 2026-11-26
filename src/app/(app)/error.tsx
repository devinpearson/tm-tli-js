"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";

/** Catches failures in learner pages; the shell and navigation stay usable around it. */
export default function LearnerError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // The digest matches the full error in the server log (production hides the message).
    console.error(`Learner page failed (digest ${error.digest ?? "none"})`, error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto max-w-lg space-y-4 py-10 text-center">
      <h2 className="text-2xl font-semibold tracking-tight">Something went wrong</h2>
      <p className="text-muted-foreground">
        This page didn&apos;t load. Your progress is saved, so nothing is lost. Try again, or go
        back to your dashboard.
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
        <ButtonLink href="/dashboard" variant="outline">
          Go to dashboard
        </ButtonLink>
      </div>
    </div>
  );
}
