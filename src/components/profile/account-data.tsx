"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deletionConfirmed, exportFilename } from "@/lib/legal";

/**
 * "Your data" on the profile page: download everything stored about you, or delete your account
 * (src/app/api/account). Explained in the Privacy notice.
 */
export function AccountData({ email }: { email: string }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function download() {
    setDownloading(true);
    setDownloadError(null);
    try {
      const response = await fetch("/api/account/export");
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setDownloadError(data.error ?? "Couldn't prepare your data. Please try again.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = exportFilename();
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError("Couldn't prepare your data. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  async function deleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail: typed }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setDeleteError(data.error ?? "Couldn't delete your account. Please try again.");
        setDeleting(false);
        return;
      }
      await signOut({ callbackUrl: "/" });
    } catch {
      setDeleteError("Couldn't delete your account. Please try again.");
      setDeleting(false);
    }
  }

  const matches = deletionConfirmed(typed, email);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Your data</h3>
        </CardTitle>
        <CardDescription>
          What's stored about you and why is in the{" "}
          <Link href="/privacy" className="font-medium text-primary underline underline-offset-2">
            Privacy notice
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <section aria-labelledby="download-heading" className="space-y-2">
          <h4 id="download-heading" className="text-sm font-medium">
            Download my data
          </h4>
          <p className="text-sm text-muted-foreground">
            A JSON file with your profile, course and lesson progress, quiz answers, and completed
            courses with their certificate codes.
          </p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full sm:w-auto"
            onClick={download}
            disabled={downloading}
          >
            {downloading ? "Preparing..." : "Download my data"}
          </Button>
          {downloadError ? (
            <p className="text-sm text-destructive" role="alert">
              {downloadError}
            </p>
          ) : null}
        </section>

        <section
          aria-labelledby="delete-heading"
          className="space-y-3 rounded-lg border border-destructive/40 p-4"
        >
          <h4 id="delete-heading" className="text-sm font-medium text-destructive">
            Delete my account
          </h4>
          <p className="text-sm text-muted-foreground">This deletes everything about you:</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>your profile, club and officer details;</li>
            <li>your course and lesson progress and quiz answers;</li>
            <li>
              your completed courses and certificates. Their verify links will stop working, and
              your completions will no longer count in the district's officer-training reports.
            </li>
          </ul>
          <p className="text-sm font-medium">
            It can't be undone. Download your data first if you want a copy.
          </p>
          {confirming ? (
            <form onSubmit={deleteAccount} className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="confirmEmail">Type your email address ({email}) to confirm</Label>
                <Input
                  id="confirmEmail"
                  type="email"
                  autoComplete="off"
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                />
              </div>
              {deleteError ? (
                <p className="text-sm text-destructive" role="alert">
                  {deleteError}
                </p>
              ) : null}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="submit"
                  variant="destructive"
                  className="min-h-11"
                  disabled={!matches || deleting}
                >
                  {deleting ? "Deleting..." : "Delete my account permanently"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  onClick={() => {
                    setConfirming(false);
                    setTyped("");
                    setDeleteError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full border-destructive/40 text-destructive sm:w-auto"
              onClick={() => setConfirming(true)}
            >
              Delete my account...
            </Button>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
