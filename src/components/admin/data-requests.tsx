"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * "Data requests" on an admin's user page (backlog 8.6): for a member who asks the district by
 * email for their data or to be deleted (POPIA). The download is the same file as the profile's
 * "Download my data"; deleting needs their email typed. Both are audited in the admin's name.
 */
export function DataRequests({
  userId,
  userName,
  email,
  completions,
  isSelf,
}: {
  userId: string;
  userName: string;
  email: string;
  /** Certificates that stop verifying once the account is deleted. */
  completions: number;
  /** The admin's own account: they delete it from their profile instead. */
  isSelf: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === email.trim().toLowerCase();

  async function remove(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/users/${userId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail: typed }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to delete the account.");
        return;
      }
      router.push("/admin/users?deleted=1");
      router.refresh();
    } catch {
      setError("Unable to delete the account. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Data requests</h3>
        </CardTitle>
        <CardDescription>
          For a member who asks the district for their data or to be deleted. Members can also do
          both themselves from their profile.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="space-y-2">
          <p>
            Everything TLI stores about {userName}, as one JSON file to send them. The download is
            recorded in the audit log.
          </p>
          <ExternalButtonLink
            href={`/api/admin/users/${userId}/export`}
            variant="outline"
            className="w-full md:w-auto"
          >
            Download their data
          </ExternalButtonLink>
        </div>

        <div className="space-y-2 border-t pt-4">
          {isSelf ? (
            <p className="text-muted-foreground">
              This is your account: delete it from your profile.
            </p>
          ) : confirming ? (
            <form
              onSubmit={remove}
              className="space-y-3 rounded-lg border border-destructive/50 p-3"
            >
              <p>
                Deleting removes {userName}'s account, progress and quiz attempts for good.
                {completions > 0
                  ? ` Their ${completions === 1 ? "certificate stops" : `${completions} certificates stop`} verifying, and their training no longer counts for their club.`
                  : ""}{" "}
                It can't be undone.
              </p>
              <div className="space-y-2">
                <Label htmlFor={`${id}-email`}>Type their email address to confirm</Label>
                <Input
                  id={`${id}-email`}
                  value={typed}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={email}
                  onChange={(event) => setTyped(event.target.value)}
                />
              </div>
              {error ? (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              ) : null}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="submit"
                  variant="destructive"
                  className="min-h-11"
                  disabled={busy || !matches}
                >
                  {busy ? (
                    "Deleting…"
                  ) : (
                    <>
                      Delete account<span className="sr-only"> of {userName}</span>
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => {
                    setConfirming(false);
                    setTyped("");
                    setError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <>
              <p>
                Delete {userName}'s account at their request. Their certificates stop verifying.
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full border-destructive/50 text-destructive md:w-auto"
                onClick={() => setConfirming(true)}
              >
                Delete their account…
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
