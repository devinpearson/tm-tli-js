/**
 * Numbers for the admin overview (/admin).
 *
 * The shaping rules (weeks, rates, lesson order) are pure functions so they can be unit-tested.
 * `getAdminOverview` runs the aggregate queries: counts and groupBys only, never every row.
 */

export type ProgressStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** Monday 00:00 UTC of the week the date falls in (the same week as Postgres `date_trunc('week')`). */
export function startOfUtcWeek(date: Date): Date {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * DAY_MS);
}

/** The first instant counted by `weeklyCompletionSeries`: Monday of the earliest week shown. */
export function weeklySeriesStart(now: Date, weeks = 12): Date {
  return new Date(startOfUtcWeek(now).getTime() - (weeks - 1) * WEEK_MS);
}

export type WeekCount = { weekStart: Date; count: number };

/**
 * One entry per week, oldest first, ending with the week `now` is in. Weeks with no completions
 * are 0; rows outside the range are ignored. `rows` are already grouped by week in SQL, but any
 * date inside a week is accepted.
 */
export function weeklyCompletionSeries(
  rows: { week: Date; count: number }[],
  now: Date,
  weeks = 12,
): WeekCount[] {
  const first = weeklySeriesStart(now, weeks).getTime();
  const counts = new Array<number>(weeks).fill(0);
  for (const row of rows) {
    const index = Math.round((startOfUtcWeek(row.week).getTime() - first) / WEEK_MS);
    if (index >= 0 && index < weeks) counts[index] += row.count;
  }
  return counts.map((count, i) => ({ weekStart: new Date(first + i * WEEK_MS), count }));
}

/** Share as a whole percent, or null when there is nothing to divide by. */
export function rate(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

export function formatRate(value: number | null): string {
  return value === null ? "–" : `${value}%`;
}

/** A clean top for a count axis: 1, 2, 5 or 10 times a power of ten, at least 1. */
export function niceCeiling(max: number): number {
  if (max <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5, 10]) {
    if (step * power >= max) return step * power;
  }
  return 10 * power;
}

export type CourseRef = { id: string; title: string; slug: string };

export type CourseStatusSummary = CourseRef & {
  enrolled: number;
  notStarted: number;
  inProgress: number;
  completed: number;
  /** Completed now as a share of enrolled; null with no enrolments. */
  completionRate: number | null;
};

/** Joins `CourseProgress` counts grouped by course and status onto the courses, in course order. */
export function summariseCourses(
  courses: CourseRef[],
  groups: { courseId: string; status: ProgressStatus; count: number }[],
): CourseStatusSummary[] {
  return courses.map((course) => {
    const counts = { NOT_STARTED: 0, IN_PROGRESS: 0, COMPLETED: 0 };
    for (const group of groups) {
      if (group.courseId === course.id) counts[group.status] += group.count;
    }
    const enrolled = counts.NOT_STARTED + counts.IN_PROGRESS + counts.COMPLETED;
    return {
      ...course,
      enrolled,
      notStarted: counts.NOT_STARTED,
      inProgress: counts.IN_PROGRESS,
      completed: counts.COMPLETED,
      completionRate: rate(counts.COMPLETED, enrolled),
    };
  });
}

/**
 * The course whose lesson drop-off is shown: the one asked for by slug, otherwise the one with
 * the most enrolments (the first in course order on a tie), or null when there are no courses.
 */
export function pickDropOffCourse<T extends { slug: string; enrolled: number }>(
  courses: T[],
  requestedSlug?: string | null,
): T | null {
  const requested = requestedSlug ? courses.find((c) => c.slug === requestedSlug) : undefined;
  if (requested) return requested;
  let best: T | null = null;
  for (const course of courses) {
    if (!best || course.enrolled > best.enrolled) best = course;
  }
  return best;
}

export type LessonRef = {
  id: string;
  title: string;
  required: boolean;
  sortOrder: number;
  moduleTitle: string;
  moduleSortOrder: number;
};

/** Lessons in the order learners meet them: by module, then by lesson (as `flattenLessons`). */
export function orderLessons<T extends Pick<LessonRef, "sortOrder" | "moduleSortOrder">>(
  lessons: T[],
): T[] {
  return lessons
    .map((lesson, index) => ({ lesson, index }))
    .sort(
      (a, b) =>
        a.lesson.moduleSortOrder - b.lesson.moduleSortOrder ||
        a.lesson.sortOrder - b.lesson.sortOrder ||
        a.index - b.index,
    )
    .map(({ lesson }) => lesson);
}

export type LessonDropOff = LessonRef & {
  /** Position in the course, from 1. */
  position: number;
  /** Enrolled learners with any progress on the lesson (completed ones included). */
  started: number;
  completed: number;
  startedRate: number | null;
  completedRate: number | null;
};

/**
 * Per lesson, in course order: how many enrolled learners started and completed it.
 * `groups` are `LessonProgress` counts grouped by lesson and `completed`.
 */
export function lessonDropOff(
  lessons: LessonRef[],
  groups: { lessonId: string; completed: boolean; count: number }[],
  enrolled: number,
): LessonDropOff[] {
  return orderLessons(lessons).map((lesson, index) => {
    let started = 0;
    let completed = 0;
    for (const group of groups) {
      if (group.lessonId !== lesson.id) continue;
      started += group.count;
      if (group.completed) completed += group.count;
    }
    return {
      ...lesson,
      position: index + 1,
      started,
      completed,
      startedRate: rate(started, enrolled),
      completedRate: rate(completed, enrolled),
    };
  });
}

export type AdminOverview = {
  learners: number;
  admins: number;
  activeLearners: number;
  recentCompletions: number;
  publishedCourses: number;
  courses: CourseStatusSummary[];
  weekly: WeekCount[];
  dropOff: { course: CourseStatusSummary; lessons: LessonDropOff[] } | null;
};

/** Every number on /admin. `courseSlug` picks the drop-off course (search param `course`). */
export async function getAdminOverview(
  courseSlug: string | null,
  now: Date = new Date(),
): Promise<AdminOverview> {
  // Imported here so the rules above can be unit-tested without a database connection.
  const { prisma } = await import("@/lib/prisma");
  const since30 = new Date(now.getTime() - 30 * DAY_MS);
  const weeklyStart = weeklySeriesStart(now);

  const [users, admins, active, recentCompletions, courses, statusGroups, weekRows] =
    await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: "ADMIN" } }),
      prisma.$queryRaw<{ count: number }[]>`
        SELECT COUNT(DISTINCT "userId")::int AS count
        FROM "LessonProgress"
        WHERE "updatedAt" >= ${since30}`,
      prisma.courseCompletion.count({ where: { completedAt: { gte: since30 } } }),
      prisma.course.findMany({
        where: { published: true },
        orderBy: { title: "asc" },
        select: { id: true, title: true, slug: true },
      }),
      prisma.courseProgress.groupBy({
        by: ["courseId", "status"],
        where: { course: { published: true } },
        _count: { _all: true },
      }),
      prisma.$queryRaw<{ week: Date; count: number }[]>`
        SELECT date_trunc('week', "completedAt") AS week, COUNT(*)::int AS count
        FROM "CourseCompletion"
        WHERE "completedAt" >= ${weeklyStart}
        GROUP BY 1`,
    ]);

  const summaries = summariseCourses(
    courses,
    statusGroups.map((g) => ({ courseId: g.courseId, status: g.status, count: g._count._all })),
  );
  const chosen = pickDropOffCourse(summaries, courseSlug);

  let dropOff: AdminOverview["dropOff"] = null;
  if (chosen) {
    const [lessons, lessonGroups] = await Promise.all([
      prisma.lesson.findMany({
        where: { module: { courseId: chosen.id } },
        select: {
          id: true,
          title: true,
          required: true,
          sortOrder: true,
          module: { select: { title: true, sortOrder: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.lessonProgress.groupBy({
        by: ["lessonId", "completed"],
        where: {
          lesson: { module: { courseId: chosen.id } },
          user: { courseProgress: { some: { courseId: chosen.id } } },
        },
        _count: { _all: true },
      }),
    ]);
    dropOff = {
      course: chosen,
      lessons: lessonDropOff(
        lessons.map((l) => ({
          id: l.id,
          title: l.title,
          required: l.required,
          sortOrder: l.sortOrder,
          moduleTitle: l.module.title,
          moduleSortOrder: l.module.sortOrder,
        })),
        lessonGroups.map((g) => ({
          lessonId: g.lessonId,
          completed: g.completed,
          count: g._count._all,
        })),
        chosen.enrolled,
      ),
    };
  }

  return {
    learners: users,
    admins,
    activeLearners: active[0]?.count ?? 0,
    recentCompletions,
    publishedCourses: courses.length,
    courses: summaries,
    weekly: weeklyCompletionSeries(weekRows, now),
    dropOff,
  };
}
