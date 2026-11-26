/**
 * Editing a course people are already taking. Completed stays completed: a learner whose
 * CourseProgress.completedAt is set keeps "Completed", 100% and their certificate whatever the
 * course requires later (getLearnerCourseState in src/lib/courses.ts). Learners part-way through
 * have to meet the new requirements, so before an admin raises them the editor says how many
 * learners that affects, in the words below.
 *
 * No Prisma import beyond types: the editor's client components use the wording, and the one
 * database read takes the client (or transaction) it runs on.
 */

import type { Prisma } from "@prisma/client";

export type RequirementSettings = {
  minWatchPercent: number;
  minTotalPlayedSeconds: number | null;
  requireAttestation: boolean;
};

export type RaisedRequirement = "minWatchPercent" | "minTotalPlayedSeconds" | "requireAttestation";

/**
 * Which of the changes in `next` make the course harder to complete than `current`: a higher
 * watch requirement or minimum total watch time, or attestation turned on. Lowering a rule or
 * turning one off only makes the remaining work smaller, so it isn't listed.
 */
export function raisedRequirements(
  current: RequirementSettings,
  next: Partial<RequirementSettings>,
): RaisedRequirement[] {
  const raised: RaisedRequirement[] = [];
  if (
    next.minWatchPercent !== undefined &&
    Number.isFinite(next.minWatchPercent) &&
    next.minWatchPercent > current.minWatchPercent
  ) {
    raised.push("minWatchPercent");
  }
  if (
    next.minTotalPlayedSeconds !== undefined &&
    (next.minTotalPlayedSeconds ?? 0) > (current.minTotalPlayedSeconds ?? 0)
  ) {
    raised.push("minTotalPlayedSeconds");
  }
  if (next.requireAttestation === true && !current.requireAttestation) {
    raised.push("requireAttestation");
  }
  return raised;
}

/** True when a lesson change adds to what learners must watch: a new or newly required lesson. */
export function lessonChangeRaisesRequirements(
  before: { required: boolean } | null,
  after: { required: boolean } | null,
): boolean {
  if (!after?.required) return false;
  return !before?.required;
}

/** Learners a course change can affect, read when the editor opens. */
export type LearnerImpact = {
  /** CourseProgress.completedAt is set: they keep their completion. */
  completed: number;
  /** Started (IN_PROGRESS) and not completed: they'll have to meet the new rules. */
  inProgress: number;
};

function learners(count: number): string {
  return `${count} learner${count === 1 ? "" : "s"}`;
}

/**
 * What raising a requirement does, shown before it's saved: "Learners affected: 3 completed (they
 * keep their completion), 5 in progress (they'll need to meet the new requirement)." Null when no
 * one has started the course, as there's nothing to warn about.
 */
export function requirementImpactMessage(impact: LearnerImpact): string | null {
  if (impact.completed === 0 && impact.inProgress === 0) return null;
  return `Learners affected: ${impact.completed} completed (they keep their completion), ${impact.inProgress} in progress (they'll need to meet the new requirement).`;
}

/** The standing notice above the modules list of a course people have started. */
export function lessonChangeNotice(impact: LearnerImpact): string | null {
  const { completed, inProgress } = impact;
  if (completed === 0 && inProgress === 0) return null;
  const done =
    completed === 0
      ? "No learners have completed this course yet"
      : `${learners(completed)} ${completed === 1 ? "has" : "have"} completed this course`;
  const partWay =
    inProgress === 0
      ? "none are part-way through"
      : `${inProgress} ${inProgress === 1 ? "is" : "are"} part-way through`;
  const consequence =
    inProgress === 0
      ? "Adding or requiring lessons doesn't change anyone's completion."
      : `Adding or requiring lessons changes what ${
          inProgress === 1 ? "that learner still needs" : `those ${inProgress} learners still need`
        }; completions are kept.`;
  return `${done} and ${partWay}. ${consequence}`;
}

/** What a learner who already completed the course sees next to a lesson they haven't met. */
export function changedAfterCompletionLabel(lesson: { createdAt: Date }, completedAt: Date) {
  return lesson.createdAt > completedAt
    ? "Added after you completed this course"
    : "Updated after you completed this course";
}

// --- Read (runs on the caller's client or transaction) -------------------------------------

type Db = Prisma.TransactionClient;

export async function loadLearnerImpact(db: Db, courseId: string): Promise<LearnerImpact> {
  // One after another: inside an interactive transaction there is a single connection.
  const completed = await db.courseProgress.count({
    where: { courseId, completedAt: { not: null } },
  });
  const inProgress = await db.courseProgress.count({
    where: { courseId, completedAt: null, status: "IN_PROGRESS" },
  });
  return { completed, inProgress };
}
