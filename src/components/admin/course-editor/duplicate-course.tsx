"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { sendJson } from "./api";

/**
 * "Duplicate for next year": asks for the copy's title, then creates an unpublished copy of the
 * course with its settings, modules, lessons and quizzes, and opens it.
 */
export function DuplicateCourseButton({ courseId, title }: { courseId: string; title: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(`${title} (copy)`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function duplicate() {
    if (!draft.trim()) return setError("Give the copy a title.");
    setBusy(true);
    setError(null);
    const result = await sendJson<{ id: string }>(
      `/api/admin/courses/${courseId}/duplicate`,
      "POST",
      { title: draft.trim() },
    );
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setOpen(false);
    router.push(`/admin/courses/${result.data.id}`);
    router.refresh();
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full md:w-auto"
        onClick={() => {
          setDraft(`${title} (copy)`);
          setError(null);
          setOpen(true);
        }}
      >
        Duplicate for next year
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Duplicate “{title}”?</DialogTitle>
            <DialogDescription className="space-y-2" render={<div />}>
              <p>
                Makes a new, unpublished course with the same settings (target roles, officer
                training, attestation, lesson sequence, watch rules), modules, lessons and quizzes.
                Videos and files are shared, not copied again.
              </p>
              <p>
                Learners' progress and completions stay with this course. Edit the copy for next
                year, then publish it (or schedule it) when it's ready.
              </p>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="duplicate-title">Title of the copy</Label>
            <Input
              id="duplicate-title"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void duplicate();
              }}
            />
            <p className="text-xs text-muted-foreground">
              Its web address is made from the title; you can change both afterwards.
            </p>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" className="min-h-11" disabled={busy} onClick={duplicate}>
              {busy ? "Duplicating…" : "Duplicate course"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
