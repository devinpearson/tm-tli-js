"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { type CourseImpact, courseDeleteImpact } from "@/lib/course-editing";

import { sendJson } from "./api";
import { ConfirmDialog } from "./confirm-dialog";
import { Hint } from "./fields";

/** Section 3: deleting the whole course, after a confirmation that names it and its learners. */
export function DeleteCourseSection({
  courseId,
  title,
  impact,
}: {
  courseId: string;
  title: string;
  impact: CourseImpact;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const lines = courseDeleteImpact(impact);

  return (
    <section
      className="space-y-3 rounded-lg border border-destructive/40 p-4"
      aria-labelledby="delete-course-heading"
    >
      <h3 id="delete-course-heading" className="text-lg font-semibold">
        3. Delete course
      </h3>
      <Hint>
        Removes the course, its modules and lessons, and every learner's progress in it. Completion
        records and certificates are kept. To hide a course without losing anything, untick
        Published instead.
      </Hint>
      <Button
        type="button"
        variant="destructive"
        className="min-h-11 w-full md:w-auto"
        onClick={() => setConfirming(true)}
      >
        Delete course
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete "${title}"?`}
        confirmLabel="Delete course"
        busyLabel="Deleting…"
        // Typing the title is only asked for when learners would lose progress.
        typeToConfirm={impact.enrolled > 0 ? title : undefined}
        onConfirm={async () => {
          const result = await sendJson(`/api/admin/courses/${courseId}`, "DELETE");
          if (!result.ok) return result.error;
          router.push("/admin/courses");
          router.refresh();
          return null;
        }}
      >
        <p>This deletes the course with its modules and lessons. It can't be undone.</p>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p>The deletion is recorded in the audit log under your name.</p>
      </ConfirmDialog>
    </section>
  );
}
