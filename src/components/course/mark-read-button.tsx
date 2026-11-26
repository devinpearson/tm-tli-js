"use client";

import { CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";

/** "Mark as read" under a reading lesson (POST /api/lessons/[id]/read). */
export function MarkReadButton({
  lessonId,
  read,
  preview = false,
}: {
  lessonId: string;
  read: boolean;
  /** An admin previewing a draft: nothing is recorded, so the button is off. */
  preview?: boolean;
}) {
  const router = useRouter();
  const [done, setDone] = useState(read);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function markRead() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/lessons/${lessonId}/read`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" ? data.error : "That didn't save. Try again.");
        return;
      }
      setDone(true);
      setMessage(
        data.courseCompleted ? "Marked as read. You've completed the course!" : "Marked as read.",
      );
      router.refresh();
    } catch {
      setError("The server couldn't be reached. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-4">
      {done ? (
        <p className="flex items-center gap-2 text-sm font-medium text-primary">
          <CheckCircle2 aria-hidden className="size-5" />
          You've read this lesson.
        </p>
      ) : preview ? (
        <>
          <Button type="button" className="min-h-11 w-full md:w-auto" disabled>
            Mark as read
          </Button>
          <p className="text-xs text-muted-foreground">
            Preview: nothing is recorded, so this button is off.
          </p>
        </>
      ) : (
        <>
          <Button
            type="button"
            className="min-h-11 w-full md:w-auto"
            disabled={saving}
            onClick={markRead}
          >
            {saving ? "Saving…" : "Mark as read"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Mark the lesson as read when you've finished it, to complete it.
          </p>
        </>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {message}
      </p>
    </div>
  );
}
