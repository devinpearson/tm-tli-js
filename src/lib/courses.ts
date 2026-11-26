import type { Course, CourseProgress, Lesson, LessonProgress, Module } from "@prisma/client";

export type CourseWithContent = Course & {
  modules: (Module & { lessons: Lesson[] })[];
};

export type LessonWithModule = Lesson & {
  module: Module & { course: Course };
};

export function flattenLessons(course: CourseWithContent): Lesson[] {
  return course.modules
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((module) => module.lessons.slice().sort((a, b) => a.sortOrder - b.sortOrder));
}

export function getLessonPercent(
  lesson: Lesson,
  progress?: Pick<LessonProgress, "playedSeconds"> | null,
): number {
  if (!lesson.durationSeconds) return 0;
  const played = progress?.playedSeconds ?? 0;
  return Math.min(100, Math.round((played / lesson.durationSeconds) * 100));
}

export function isLessonComplete(
  lesson: Lesson,
  progress: Pick<LessonProgress, "playedSeconds" | "completed"> | null | undefined,
  minWatchPercent: number,
): boolean {
  if (!progress) return false;
  if (progress.completed) return true;
  return getLessonPercent(lesson, progress) >= minWatchPercent;
}

export function computeCoursePercent(
  course: CourseWithContent,
  lessonProgressMap: Map<string, LessonProgress>,
): number {
  const requiredLessons = flattenLessons(course).filter((l) => l.required);
  if (requiredLessons.length === 0) return 0;

  const total = requiredLessons.reduce((sum, lesson) => {
    const progress = lessonProgressMap.get(lesson.id);
    return sum + getLessonPercent(lesson, progress);
  }, 0);

  return Math.round(total / requiredLessons.length);
}

export function evaluateCourseCompletion(
  course: CourseWithContent,
  lessonProgressMap: Map<string, LessonProgress>,
  courseProgress: Pick<CourseProgress, "totalPlayedSeconds"> & {
    attestation?: { id: string } | null;
  },
): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const requiredLessons = flattenLessons(course).filter((l) => l.required);

  for (const lesson of requiredLessons) {
    const progress = lessonProgressMap.get(lesson.id);
    if (!isLessonComplete(lesson, progress, course.minWatchPercent)) {
      reasons.push(`Lesson "${lesson.title}" has not met the watch requirement.`);
    }
  }

  if (
    course.minTotalPlayedSeconds &&
    courseProgress.totalPlayedSeconds < course.minTotalPlayedSeconds
  ) {
    reasons.push("Total watch time requirement not met.");
  }

  if (course.requireAttestation && !courseProgress.attestation) {
    reasons.push("Course attestation is required.");
  }

  return { ready: reasons.length === 0, reasons };
}

export function getNextLesson(
  course: CourseWithContent,
  lessonProgressMap: Map<string, LessonProgress>,
  minWatchPercent: number,
): Lesson | null {
  const lessons = flattenLessons(course);
  return (
    lessons.find(
      (lesson) =>
        lesson.required &&
        !isLessonComplete(lesson, lessonProgressMap.get(lesson.id), minWatchPercent),
    ) ?? null
  );
}

export function getContinueTarget(
  course: CourseWithContent,
  courseProgress: CourseProgress | null,
  lessonProgressMap: Map<string, LessonProgress>,
): Lesson | null {
  if (courseProgress?.status === "COMPLETED" || courseProgress?.completedAt) {
    return null;
  }

  const lessons = flattenLessons(course);
  if (lessons.length === 0) return null;

  if (courseProgress?.lastLessonId) {
    const last = lessons.find((l) => l.id === courseProgress.lastLessonId);
    // A lesson that was opened but never watched can be locked when the sequence is enforced.
    if (last && !getLockedLessonIds(course, lessonProgressMap).has(last.id)) return last;
  }

  return getNextLesson(course, lessonProgressMap, course.minWatchPercent) ?? lessons[0];
}

export function getCourseDurationSeconds(course: CourseWithContent): number {
  return flattenLessons(course).reduce((sum, lesson) => sum + lesson.durationSeconds, 0);
}

export function formatEstimatedDuration(seconds: number): string {
  if (seconds <= 0) return "Duration not set";
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? "" : "s"}`;
  }
  const mins = Math.ceil(seconds / 60);
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

export function getEstimatedDurationLabel(course: CourseWithContent): string {
  const seconds = getCourseDurationSeconds(course);
  if (seconds > 0) return formatEstimatedDuration(seconds);
  if (course.estimatedMinutes > 0) {
    return `${course.estimatedMinutes} minute${course.estimatedMinutes === 1 ? "" : "s"}`;
  }
  return "Duration not set";
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function formatStatus(status: CourseProgress["status"]): string {
  switch (status) {
    case "NOT_STARTED":
      return "Not started";
    case "IN_PROGRESS":
      return "In progress";
    case "COMPLETED":
      return "Completed";
    default:
      return status;
  }
}

/**
 * Lessons a learner can't open yet because the course enforces its sequence.
 *
 * With `enforceSequence` on, a lesson stays locked until every required lesson before it (in
 * module, then lesson order) meets the watch requirement. Optional lessons never hold anything
 * back. A lesson the learner has already started stays open, so switching the setting on part-way
 * through a course doesn't take away lessons they're in the middle of.
 */
export function getLockedLessonIds(
  course: CourseWithContent,
  lessonProgressMap: Map<string, Pick<LessonProgress, "playedSeconds" | "completed">>,
): Set<string> {
  const locked = new Set<string>();
  if (!course.enforceSequence) return locked;

  let blocked = false;
  for (const lesson of flattenLessons(course)) {
    const progress = lessonProgressMap.get(lesson.id);
    const started = !!progress && (progress.completed || progress.playedSeconds > 0);
    if (blocked && !started) locked.add(lesson.id);
    if (lesson.required && !isLessonComplete(lesson, progress, course.minWatchPercent)) {
      blocked = true;
    }
  }
  return locked;
}
