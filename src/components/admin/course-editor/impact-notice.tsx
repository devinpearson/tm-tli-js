"use client";

import { TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { LearnerImpact } from "@/lib/course-impact";
import type { AudienceCompletion } from "@/lib/recommendations";

export type CourseImpactData = LearnerImpact & {
  targetRoles: string[];
  audience: AudienceCompletion;
};

/**
 * Learners a change to the course affects (GET /api/admin/courses/[id]/impact), read when the
 * editor opens. `refresh` reads it again, e.g. after the target roles change. Null until loaded,
 * or when it couldn't be read: the editor then just doesn't warn.
 */
export function useCourseImpact(courseId: string) {
  const [impact, setImpact] = useState<CourseImpactData | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/courses/${courseId}/impact`, { cache: "no-store" });
      if (response.ok) setImpact((await response.json()) as CourseImpactData);
    } catch {
      // Offline: keep what we had.
    }
  }, [courseId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { impact, refresh };
}

/** A calm notice that a change affects learners who have started the course. */
export function ImpactNotice({ message, id }: { message: string | null; id?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-foreground"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-600" />
      <span>{message}</span>
    </p>
  );
}
