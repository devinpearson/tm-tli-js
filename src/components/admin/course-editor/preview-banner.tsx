import Link from "next/link";

/**
 * Shown to admins on the course and lesson pages of a course that isn't published. Learners get
 * a 404 for those pages, and the progress API refuses unpublished courses, so nothing watched in
 * preview is recorded.
 */
export function PreviewBanner({ courseId }: { courseId: string }) {
  return (
    <div
      role="note"
      className="space-y-1 rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm"
    >
      <p className="font-medium">Preview: this course isn't published</p>
      <p className="text-muted-foreground">
        Only admins can open it. Videos play, but nothing watched here is recorded, for you or
        anyone else, and lessons aren't locked to their order.{" "}
        <Link
          href={`/admin/courses/${courseId}`}
          className="text-primary underline underline-offset-2"
        >
          Back to the editor
        </Link>
      </p>
    </div>
  );
}
