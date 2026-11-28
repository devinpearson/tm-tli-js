import { CheckCircle2, Flag } from "lucide-react";

import { CompletionImpactNote } from "@/components/course/completion-impact";
import { ButtonLink } from "@/components/ui/button-link";
import type { ImpactMessage } from "@/lib/completion-impact";
import type { OutstandingRequirement } from "@/lib/courses";

/**
 * Shown under the course's last lesson in place of "Up next": what finishes the course. Without
 * it, a learner who passes the last quiz has nowhere obvious to go and may leave before
 * confirming the attestation that completes the course.
 */
export function FinishCourseCard({
  courseSlug,
  courseComplete,
  outstanding,
  impact = null,
}: {
  courseSlug: string;
  courseComplete: boolean;
  outstanding: OutstandingRequirement[];
  /** Once complete: what the completion counted for (officer training only). */
  impact?: ImpactMessage | null;
}) {
  const coursePath = `/courses/${courseSlug}`;

  if (courseComplete) {
    return (
      <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
        <p className="flex items-center gap-2 font-medium">
          <CheckCircle2 className="size-5 text-primary" aria-hidden="true" />
          You've completed this course.
        </p>
        <CompletionImpactNote message={impact} />
        <ButtonLink
          href={coursePath}
          variant="outline"
          className="h-auto min-h-11 w-full py-2 text-center whitespace-normal md:w-auto"
        >
          See your completion and certificate
        </ButtonLink>
      </div>
    );
  }

  const onlyAttestation =
    outstanding.length > 0 && outstanding.every((item) => item.kind === "attestation");

  if (onlyAttestation) {
    return (
      <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
        <p className="flex items-center gap-2 font-medium">
          <Flag className="size-5 text-primary" aria-hidden="true" />
          One last step
        </p>
        <p className="text-sm text-muted-foreground">
          Confirm the attestation to complete the course and get your certificate.
        </p>
        <ButtonLink
          href={`${coursePath}#attestation`}
          className="h-auto min-h-11 w-full py-2 text-center whitespace-normal md:w-auto"
        >
          Confirm and finish
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
      <p className="font-medium">This is the last lesson</p>
      <p className="text-sm text-muted-foreground">
        {outstanding.length === 1
          ? "One more thing to do before the course is complete."
          : `${outstanding.length} more things to do before the course is complete.`}
      </p>
      <ButtonLink
        href={coursePath}
        variant="outline"
        className="h-auto min-h-11 w-full py-2 text-center whitespace-normal md:w-auto"
      >
        See what's left
      </ButtonLink>
    </div>
  );
}
