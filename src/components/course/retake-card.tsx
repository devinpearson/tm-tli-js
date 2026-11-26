"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Offers to restart a completed officer-training course so it counts for the current round. */
export function RetakeCard({ courseId, roundName }: { courseId: string; roundName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function retake() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/courses/${courseId}/retake`, { method: "POST" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        setError(result.error ?? "Unable to restart the course.");
        return;
      }
      router.refresh();
    } catch {
      setError("Unable to restart the course. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Count this course for {roundName}</CardTitle>
        <CardDescription>
          Officer training counts per training round. Start this course again to count it for{" "}
          {roundName}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Your lesson progress for this course starts from zero. Your earlier completion and its
          certificate are kept.
        </p>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button
          type="button"
          className="min-h-11 w-full md:w-auto"
          disabled={busy}
          onClick={retake}
        >
          {busy ? "Restarting..." : "Start again"}
        </Button>
      </CardContent>
    </Card>
  );
}
