"use client";

import { UserCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * "Still Club Secretary?" early in a round (backlog 8.1): club elections change roles, and the
 * club's count goes by the role on each profile. "Yes" records the confirmation
 * (POST /api/profile/confirm-role); "Update my role" opens the profile.
 */
export function RoleCheck({ roles }: { roles: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/profile/confirm-role", { method: "POST" });
      if (!response.ok) {
        setError("Couldn't save that. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("Couldn't save that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="role-check-heading"
      className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
    >
      <div className="flex gap-3">
        <UserCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="space-y-1">
          <h3 id="role-check-heading" className="font-medium">
            Still {roles}?
          </h3>
          <p className="text-muted-foreground">
            A new training round has started. If your role changed at the club elections, update it
            so your training counts for the right role.
          </p>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button className="min-h-11" disabled={busy} onClick={confirm}>
          {busy ? "Saving…" : `Yes, still ${roles}`}
        </Button>
        <Link
          href="/profile"
          className="inline-flex min-h-11 items-center justify-center rounded-lg border px-4 font-medium hover:bg-muted"
        >
          Update my role
        </Link>
      </div>
    </section>
  );
}
