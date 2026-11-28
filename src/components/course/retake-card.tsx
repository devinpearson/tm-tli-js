"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * "Start again": restarts a completed officer-training course so it counts for the round open now
 * (POST /api/courses/:id/retake), then refreshes the page. On the course page, the dashboard and
 * the course list (backlog 8.1).
 */
export function RetakeButton({
  courseId,
  label = "Start again",
  className,
  variant = "default",
}: {
  courseId: string;
  label?: string;
  className?: string;
  variant?: "default" | "outline";
}) {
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
    <div className="space-y-2">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="button"
        variant={variant}
        className={cn("min-h-11 w-full md:w-auto", className)}
        disabled={busy}
        onClick={retake}
      >
        {busy ? "Restarting..." : label}
      </Button>
    </div>
  );
}

/** Offers to restart a completed officer-training course so it counts for the current round. */
export function RetakeCard({
  courseId,
  roundName,
  courseTitle,
  earlierRoundName,
}: {
  courseId: string;
  roundName: string;
  /** Given on the dashboard, where the card stands for a course: its title leads. */
  courseTitle?: string;
  /** The round the earlier completion counted for. */
  earlierRoundName?: string | null;
}) {
  return (
    <Card className={courseTitle ? "border-primary/30 bg-primary/5" : undefined}>
      <CardHeader>
        <CardTitle className="text-base">
          {courseTitle
            ? `Count ${courseTitle} for ${roundName}`
            : `Count this course for ${roundName}`}
        </CardTitle>
        <CardDescription>
          {earlierRoundName ? `You finished it in ${earlierRoundName}. ` : null}
          Officer training counts per training round. Start this course again to count it for{" "}
          {roundName}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Your lesson progress for this course starts from zero. Your earlier completion and its
          certificate are kept.
        </p>
        <RetakeButton courseId={courseId} />
      </CardContent>
    </Card>
  );
}
