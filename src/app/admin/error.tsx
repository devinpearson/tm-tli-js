"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";

/** Catches failures in admin pages; the admin navigation stays usable around it. */
export default function AdminError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // The digest matches the full error in the server log (production hides the message).
    console.error(`Admin page failed (digest ${error.digest ?? "none"})`, error);
  }, [error]);

  return (
    <div role="alert" className="max-w-lg space-y-4 py-6">
      <h2 className="text-2xl font-semibold tracking-tight">Something went wrong</h2>
      <p className="text-muted-foreground">
        This admin page didn&apos;t load. Nothing was changed. Try again, or go back to the
        overview.
      </p>
      {error.digest ? (
        <p className="text-xs text-muted-foreground">
          Server log reference: <code className="font-mono">{error.digest}</code>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" onClick={() => unstable_retry()}>
          Try again
        </Button>
        <ButtonLink href="/admin" variant="outline">
          Admin overview
        </ButtonLink>
      </div>
    </div>
  );
}
