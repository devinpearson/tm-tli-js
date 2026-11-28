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

/** The lesson fields the completion rules read. */
type LessonRule = Pick<Lesson, "type" | "durationSeconds">;

/** What the completion rules read from a learner's LessonProgress. */
type ProgressRule = { playedSeconds: number; completed?: boolean };

/**
 * A lesson's percent, as it counts towards the course percent.
 *
 * - VIDEO: the share of the video watched (playedSeconds / durationSeconds), at most 100; 0 when
 *   the duration isn't set.
 * - READING and QUIZ: 100 once complete (marked read; passed), otherwise 0. A quiz's best score
 *   is kept in LessonProgress.percentComplete for display, but doesn't count here.
 *
 * sqlLessonPercent in src/lib/reports.ts (the report's SQL) must give the same answer.
 */
export function getLessonPercent(lesson: LessonRule, progress?: ProgressRule | null): number {
  if (lesson.type !== "VIDEO") return progress?.completed ? 100 : 0;
  if (!lesson.durationSeconds) return 0;
  const played = progress?.playedSeconds ?? 0;
  return Math.min(100, Math.round((played / lesson.durationSeconds) * 100));
}

/**
 * Whether a lesson is done. Completed stays completed: once LessonProgress.completed is set it
 * stays done whatever changes. Otherwise a VIDEO is done when the watch requirement is met;
 * a READING lesson only when marked read, and a QUIZ only when passed (both set `completed`).
 */
export function isLessonComplete(
  lesson: LessonRule,
  progress: ProgressRule | null | undefined,
  minWatchPercent: number,
): boolean {
  if (!progress) return false;
  if (progress.completed) return true;
  if (lesson.type !== "VIDEO") return false;
  return getLessonPercent(lesson, progress) >= minWatchPercent;
}

/** Why a required lesson still holds the course back, in the learner's words. */
export function lessonOutstandingReason(lesson: Pick<Lesson, "type" | "title">): string {
  switch (lesson.type) {
    case "READING":
      return `Lesson "${lesson.title}" hasn't been marked as read.`;
    case "QUIZ":
      return `Quiz "${lesson.title}" hasn't been passed.`;
    default:
      return `Lesson "${lesson.title}" has not met the watch requirement.`;
  }
}

/** Reading speed used for a reading lesson's estimated time. */
export const READING_WORDS_PER_MINUTE = 200;

/** Words in a Markdown text, ignoring the Markdown syntax around them. */
export function countWords(markdown: string | null | undefined): number {
  if (!markdown) return 0;
  const text = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]/g, " ");
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/**
 * Estimated reading time in seconds: words at 200 words a minute, rounded up to a whole minute
 * (so a short text reads as "1 minute", not "18 seconds"); 0 for an empty text.
 */
export function readingTimeSeconds(markdown: string | null | undefined): number {
  const words = countWords(markdown);
  if (words === 0) return 0;
  return Math.ceil(words / READING_WORDS_PER_MINUTE) * 60;
}

/** "4 min read". */
export function formatReadingTime(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} min read`;
}

/** What a quiz adds to a course's estimated time: two minutes, however many questions. */
export const QUIZ_ESTIMATE_SECONDS = 120;

/**
 * A lesson's share of the course's estimated time: a video's duration, a reading lesson's
 * reading time (readingTimeSeconds), or QUIZ_ESTIMATE_SECONDS for a quiz.
 */
export function getLessonEstimateSeconds(
  lesson: Pick<Lesson, "type" | "durationSeconds" | "body">,
) {
  if (lesson.type === "READING") return readingTimeSeconds(lesson.body);
  if (lesson.type === "QUIZ") return QUIZ_ESTIMATE_SECONDS;
  return lesson.durationSeconds;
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
      reasons.push(lessonOutstandingReason(lesson));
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
  return flattenLessons(course).reduce((sum, lesson) => sum + getLessonEstimateSeconds(lesson), 0);
}

export function formatEstimatedDuration(seconds: number): string {
  if (seconds <= 0) return "Duration not set";
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? "" : "s"}`;
  }
  const mins = Math.ceil(seconds / 60);
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

/** Where the course's estimated time comes from (backlog 7.9). */
export type EstimateSource = "lessons" | "course" | "none";

/**
 * "lessons" when the lessons have lengths (video length, reading time, a few minutes per quiz):
 * learners then see their total. "course" when they don't and the course's own estimate is shown;
 * "none" when neither is set.
 */
export function estimatedDurationSource(
  course: Pick<Course, "estimatedMinutes"> & {
    modules: { lessons: Pick<Lesson, "type" | "durationSeconds" | "body">[] }[];
  },
): EstimateSource {
  const seconds = course.modules
    .flatMap((module) => module.lessons)
    .reduce((sum, lesson) => sum + getLessonEstimateSeconds(lesson), 0);
  if (seconds > 0) return "lessons";
  return course.estimatedMinutes > 0 ? "course" : "none";
}

/** The note after "Estimated 4 minutes" on the course page. */
export const ESTIMATE_SOURCE_NOTES: Record<EstimateSource, string> = {
  lessons: "from the lessons' lengths",
  course: "the course's estimate",
  none: "",
};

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

export type LearnerCourseState = {
  status: CourseProgress["status"];
  /** 100 once completed, whatever was added to the course since. */
  percent: number;
  completed: boolean;
  completedAt: Date | null;
  /**
   * Required lessons a learner who already completed the course hasn't met, because they were
   * added (or made required, or the watch requirement went up) after the completion. Empty for
   * anyone who hasn't completed it: for them these are simply lessons still to do.
   */
  changedSinceCompletion: Lesson[];
};

/**
 * Where a learner stands in a course, as every learner page shows it. Completed stays completed:
 * once CourseProgress.completedAt is set the course shows Completed and 100%, even if a required
 * lesson was added or a rule raised afterwards. Only learners who haven't finished are measured
 * against the course as it is now.
 */
export function getLearnerCourseState(
  course: CourseWithContent,
  courseProgress: Pick<CourseProgress, "status" | "completedAt"> | null | undefined,
  lessonProgressMap: Map<string, LessonProgress>,
): LearnerCourseState {
  const completedAt = courseProgress?.completedAt ?? null;
  if (completedAt) {
    const changedSinceCompletion = flattenLessons(course).filter(
      (lesson) =>
        lesson.required &&
        !isLessonComplete(lesson, lessonProgressMap.get(lesson.id), course.minWatchPercent),
    );
    return {
      status: "COMPLETED",
      percent: 100,
      completed: true,
      completedAt,
      changedSinceCompletion,
    };
  }
  return {
    // A row can't say COMPLETED without completedAt (completeCourse sets both, a retake clears
    // both), but if one ever did, the percent below would contradict it: go by completedAt.
    status:
      courseProgress?.status && courseProgress.status !== "COMPLETED"
        ? courseProgress.status
        : courseProgress
          ? "IN_PROGRESS"
          : "NOT_STARTED",
    percent: computeCoursePercent(course, lessonProgressMap),
    completed: false,
    completedAt: null,
    changedSinceCompletion: [],
  };
}

/** "Video", "Reading" or "Quiz". */
export function lessonTypeLabel(type: Lesson["type"]): string {
  return type === "READING" ? "Reading" : type === "QUIZ" ? "Quiz" : "Video";
}

/**
 * What's shown after the type next to a lesson in the outline: the video's duration ("4m 30s"),
 * the reading time ("3 min read"), or the quiz's pass mark ("pass mark 80%").
 */
export function lessonLengthLabel(
  lesson: Pick<Lesson, "type" | "durationSeconds" | "body" | "passPercent">,
) {
  if (lesson.type === "READING") return formatReadingTime(readingTimeSeconds(lesson.body));
  if (lesson.type === "QUIZ") return `pass mark ${lesson.passPercent}%`;
  return formatDuration(lesson.durationSeconds);
}

/**
 * A lesson's status in the outline. VIDEO: "Completed", "40% watched" or "Not started".
 * READING: "Read" or "Not started". QUIZ: "Passed 85%", "Best 60%, not passed yet" or
 * "Not started" (the best score is LessonProgress.percentComplete).
 */
export function lessonStatusLabel(
  lesson: Pick<Lesson, "type" | "durationSeconds">,
  progress:
    | Pick<LessonProgress, "playedSeconds" | "completed" | "percentComplete">
    | null
    | undefined,
  minWatchPercent: number,
): string {
  const complete = isLessonComplete(lesson, progress, minWatchPercent);
  if (lesson.type === "READING") return complete ? "Read" : "Not started";
  if (lesson.type === "QUIZ") {
    if (!progress) return "Not started";
    return complete
      ? `Passed ${progress.percentComplete}%`
      : `Best ${progress.percentComplete}%, not passed yet`;
  }
  if (complete) return "Completed";
  const percent = getLessonPercent(lesson, progress);
  return percent === 0 ? "Not started" : `${percent}% watched`;
}

/**
 * The course as the lesson outline needs it in the browser: reading lessons keep a stand-in body
 * with the same number of words (so reading times stay right) instead of their text, so a locked
 * or unopened reading isn't sent to the page.
 */
export function withoutReadingText<T extends CourseWithContent>(course: T): T {
  return {
    ...course,
    modules: course.modules.map((module) => ({
      ...module,
      lessons: module.lessons.map((lesson) =>
        lesson.type === "READING" && lesson.body
          ? { ...lesson, body: "word ".repeat(countWords(lesson.body)).trim() }
          : lesson,
      ),
    })),
  };
}

/**
 * One thing a learner still has to do to complete a course, in their words. A lesson's item
 * names the lesson (the course page links its title): `before` "title" `after`, e.g.
 * Watch "Planning a successful term" (60% watched, need 90%). `text` is the whole sentence.
 */
export type OutstandingRequirement =
  | {
      kind: "lesson";
      lesson: Pick<Lesson, "id" | "title" | "type">;
      /** The course keeps this lesson closed until the ones before it are done. */
      locked: boolean;
      before: string;
      after: string;
      text: string;
    }
  | { kind: "watchTime" | "attestation"; text: string };

function lessonRequirement(
  lesson: Lesson,
  progress: LessonProgress | undefined,
  minWatchPercent: number,
  locked: boolean,
): OutstandingRequirement {
  let before: string;
  let after = "";
  if (lesson.type === "READING") {
    before = "Mark";
    after = " as read";
  } else if (lesson.type === "QUIZ") {
    before = "Pass the quiz";
    after = progress
      ? ` (best ${progress.percentComplete}%, need ${lesson.passPercent}%)`
      : ` (pass mark ${lesson.passPercent}%)`;
  } else {
    before = "Watch";
    const percent = getLessonPercent(lesson, progress);
    if (percent > 0) after = ` (${percent}% watched, need ${minWatchPercent}%)`;
  }
  return {
    kind: "lesson",
    lesson: { id: lesson.id, title: lesson.title, type: lesson.type },
    locked,
    before,
    after,
    text: `${before} "${lesson.title}"${after}`,
  };
}

/** "12 minutes", "1 minute", "45 seconds". */
function minutesText(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const mins = Math.floor(seconds / 60);
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

/**
 * What stands between a learner and completing the course, in order: each required lesson not
 * done yet, the total watch time when the course sets one, then the attestation. The same rules
 * as evaluateCourseCompletion (which the routes use), worded for the course page. Empty once the
 * course is completed: completed stays completed (see getLearnerCourseState).
 */
export function getOutstandingRequirements(
  course: CourseWithContent,
  lessonProgressMap: Map<string, LessonProgress>,
  courseProgress:
    | (Pick<CourseProgress, "totalPlayedSeconds" | "completedAt"> & {
        attestation?: { id: string } | null;
      })
    | null
    | undefined,
): OutstandingRequirement[] {
  if (courseProgress?.completedAt) return [];
  const locked = getLockedLessonIds(course, lessonProgressMap);
  const items: OutstandingRequirement[] = flattenLessons(course)
    .filter(
      (lesson) =>
        lesson.required &&
        !isLessonComplete(lesson, lessonProgressMap.get(lesson.id), course.minWatchPercent),
    )
    .map((lesson) =>
      lessonRequirement(
        lesson,
        lessonProgressMap.get(lesson.id),
        course.minWatchPercent,
        locked.has(lesson.id),
      ),
    );

  const played = courseProgress?.totalPlayedSeconds ?? 0;
  if (course.minTotalPlayedSeconds && played < course.minTotalPlayedSeconds) {
    items.push({
      kind: "watchTime",
      text: `Watch at least ${minutesText(course.minTotalPlayedSeconds)} of video in total (${minutesText(played)} so far)`,
    });
  }

  if (course.requireAttestation && !courseProgress?.attestation) {
    items.push({
      kind: "attestation",
      text:
        items.length > 0
          ? "Confirm the attestation, once everything above is done"
          : "Confirm the attestation",
    });
  }
  return items;
}

/**
 * The dashboard's one line about a course that isn't completed: where to start, or the next thing
 * to do ("Next: Watch "Roles" (40% watched, need 90%) · 2 more to do"). Empty once completed (the
 * dashboard shows the completion date) or when nothing is left that the learner can act on.
 */
export function courseNextStepText(
  course: CourseWithContent,
  lessonProgressMap: Map<string, LessonProgress>,
  courseProgress:
    | (Pick<CourseProgress, "totalPlayedSeconds" | "completedAt"> & {
        attestation?: { id: string } | null;
      })
    | null
    | undefined,
): string {
  const outstanding = getOutstandingRequirements(course, lessonProgressMap, courseProgress);
  if (outstanding.length === 0) return "";
  const started = flattenLessons(course).some((lesson) => {
    const progress = lessonProgressMap.get(lesson.id);
    return !!progress && (progress.completed || progress.playedSeconds > 0);
  });
  const first = outstanding[0];
  if (!started && first.kind === "lesson") return `Start with "${first.lesson.title}"`;
  const remaining = outstanding.length - 1;
  const more = remaining > 0 ? ` · ${remaining} more to do` : "";
  return `Next: ${first.text.replace(/, once everything above is done$/, "")}${more}`;
}
