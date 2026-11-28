import {
  type CourseProgress,
  type LessonMediaType,
  type LessonProgress,
  Prisma,
} from "@prisma/client";
import { type CourseWithContent, getLearnerCourseState } from "@/lib/courses";
import { formatOfficerRoles, officerRolesOf } from "@/lib/officer-roles";
import { prisma } from "@/lib/prisma";
import { type AudienceCompletion, audienceCompletion, groupByRole } from "@/lib/recommendations";
import {
  cursorAfter,
  paginate,
  REPORT_CSV_BATCH_SIZE,
  REPORT_PAGE_SIZE,
  type ReportCursor,
  type ReportDbRow,
  type ReportFilters,
  type ReportRoundWindow,
  type ReportRow,
  toReportRow,
} from "@/lib/reports";
import { dateKey, getTimeZone, type RoundDates, roundForCompletion } from "@/lib/training-rounds";
import { storedNameFromUrl } from "@/lib/uploads";

export async function getPublishedCourses() {
  return prisma.course.findMany({
    where: { published: true },
    orderBy: { title: "asc" },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
}

export async function getCourseBySlug(slug: string) {
  return prisma.course.findUnique({
    where: { slug },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
}

export async function getUserCourseProgress(userId: string, courseId: string) {
  return prisma.courseProgress.findUnique({
    where: { userId_courseId: { userId, courseId } },
    include: { attestation: true },
  });
}

export async function getUserLessonProgress(userId: string, lessonIds: string[]) {
  if (lessonIds.length === 0) return [];
  return prisma.lessonProgress.findMany({
    where: { userId, lessonId: { in: lessonIds } },
  });
}

export async function getDashboardData(userId: string) {
  const courses = await getPublishedCourses();
  const courseIds = courses.map((course) => course.id);

  const courseProgressList = await prisma.courseProgress.findMany({
    where: { userId, courseId: { in: courseIds } },
    include: { attestation: true },
  });

  const allLessonIds = courses.flatMap((course) =>
    course.modules.flatMap((module) => module.lessons.map((lesson) => lesson.id)),
  );

  const lessonProgressList = await getUserLessonProgress(userId, allLessonIds);

  return {
    courses,
    courseProgressList,
    lessonProgressList,
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

/**
 * The published courses as one learner sees them (dashboard and course list): each with its
 * state (completed stays completed, see getLearnerCourseState), split into the courses aimed at
 * the learner's officer role and the rest.
 */
export async function getLearnerCourses(userId: string) {
  const [user, data] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { officerRole: true, additionalOfficerRoles: true },
    }),
    getDashboardData(userId),
  ]);
  // "Club Secretary + Club Treasurer" for the headings; every role counts for recommendations.
  const officerRole = formatOfficerRoles(user) || null;
  const progressByCourse = mapProgress(data.courseProgressList);
  const lessonProgressMap = mapLessonProgress(data.lessonProgressList);
  const items = data.courses.map((course) => {
    const progress = progressByCourse.get(course.id) ?? null;
    return { course, progress, state: getLearnerCourseState(course, progress, lessonProgressMap) };
  });
  return {
    officerRole,
    lessonProgressMap,
    ...groupByRole(
      items,
      officerRolesOf(user),
      (item) => item.course.targetRoles,
      (item) => item.course.officerTraining,
    ),
  };
}

export type LearnerCourses = Awaited<ReturnType<typeof getLearnerCourses>>;

export function mapProgress(progress: CourseProgress[]): Map<string, CourseProgress> {
  return new Map(progress.map((item) => [item.courseId, item]));
}

export function mapLessonProgress(progress: LessonProgress[]): Map<string, LessonProgress> {
  return new Map(progress.map((item) => [item.lessonId, item]));
}

export async function getLessonWithCourse(lessonId: string) {
  return prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      module: {
        include: {
          course: {
            include: {
              modules: {
                orderBy: { sortOrder: "asc" },
                include: { lessons: { orderBy: { sortOrder: "asc" } } },
              },
            },
          },
        },
      },
    },
  });
}

export async function getAllCoursesAdmin() {
  return prisma.course.findMany({
    orderBy: { updatedAt: "desc" },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
      _count: { select: { courseProgress: true } },
    },
  });
}

/**
 * For each course, how many learners its target roles cover and how many of them have completed
 * it (see audienceCompletion). Two grouped counts, whatever the number of learners.
 */
/**
 * For officer-training courses, how many learners completed each in `round` (backlog 9.7): the
 * list's "5 of 13 have completed it" counts every round, and the district asks about this one.
 * By the completion's day in the district's time zone.
 */
export async function getRoundCompletionCounts(
  courseIds: string[],
  round: RoundDates,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (courseIds.length === 0) return counts;
  const timeZone = getTimeZone();
  const DAY_MS = 24 * 60 * 60 * 1000;
  // A day either side of the round's dates, then the exact rule.
  const completions = await prisma.courseCompletion.findMany({
    where: {
      courseId: { in: courseIds },
      completedAt: {
        gte: new Date(round.startsOn.getTime() - DAY_MS),
        lt: new Date(round.endsOn.getTime() + 2 * DAY_MS),
      },
    },
    select: { courseId: true, userId: true, completedAt: true },
  });
  const learners = new Map<string, Set<string>>();
  for (const completion of completions) {
    if (!completion.courseId) continue;
    if (!roundForCompletion([round], completion.completedAt, timeZone)) continue;
    const set = learners.get(completion.courseId) ?? new Set<string>();
    set.add(completion.userId);
    learners.set(completion.courseId, set);
  }
  for (const [courseId, set] of learners) counts.set(courseId, set.size);
  return counts;
}

export async function getCourseAudienceCounts(
  courses: { id: string; targetRoles: string[] }[],
): Promise<Map<string, AudienceCompletion>> {
  const result = new Map<string, AudienceCompletion>();
  if (courses.length === 0) return result;
  const [byRole, completedRows] = await Promise.all([
    prisma.user.groupBy({ by: ["officerRole"], _count: { _all: true } }),
    prisma.$queryRaw<{ courseId: string; officerRole: string | null; count: number }[]>`
      SELECT cp."courseId", u."officerRole", count(*)::int AS count
      FROM "CourseProgress" cp
      JOIN "User" u ON u.id = cp."userId"
      WHERE cp."completedAt" IS NOT NULL
        AND cp."courseId" IN (${Prisma.join(courses.map((course) => course.id))})
      GROUP BY cp."courseId", u."officerRole"
    `,
  ]);
  const learnersByRole = new Map(byRole.map((row) => [row.officerRole, row._count._all]));
  const completedByCourse = new Map<string, Map<string | null, number>>();
  for (const row of completedRows) {
    const counts = completedByCourse.get(row.courseId) ?? new Map<string | null, number>();
    counts.set(row.officerRole, row.count);
    completedByCourse.set(row.courseId, counts);
  }
  for (const course of courses) {
    result.set(
      course.id,
      audienceCompletion(
        course.targetRoles,
        learnersByRole,
        completedByCourse.get(course.id) ?? new Map(),
      ),
    );
  }
  return result;
}

export async function getCourseAdmin(id: string) {
  return prisma.course.findUnique({
    where: { id },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: {
          lessons: {
            orderBy: { sortOrder: "asc" },
            include: {
              questions: {
                orderBy: { sortOrder: "asc" },
                include: { options: { orderBy: { sortOrder: "asc" } } },
              },
            },
          },
        },
      },
    },
  });
}

/** The rounds (to name each completion's) and the round filter's window, if one is set. */
type ReportContext = { rounds: RoundDates[]; timeZone: string; window: ReportRoundWindow | null };

/** An unknown round matches nothing rather than everything. */
const NO_DAYS: ReportRoundWindow = {
  startsOn: "9999-12-31",
  endsOn: "0001-01-01",
  timeZone: "UTC",
};

async function reportContext(filters: ReportFilters): Promise<ReportContext> {
  const timeZone = getTimeZone();
  const rounds = await prisma.trainingRound.findMany({ orderBy: { startsOn: "desc" } });
  if (!filters.roundId) return { rounds, timeZone, window: null };
  const round = rounds.find((item) => item.id === filters.roundId);
  return {
    rounds,
    timeZone,
    window: round
      ? { startsOn: dateKey(round.startsOn), endsOn: dateKey(round.endsOn), timeZone }
      : NO_DAYS,
  };
}

/** A completion (alias `cc`) whose day, in the district's time zone, falls in the window. */
function completionInWindow(window: ReportRoundWindow | null): Prisma.Sql {
  if (!window) return Prisma.empty;
  return Prisma.sql`AND ((cc."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${window.timeZone})::date
    BETWEEN ${window.startsOn}::date AND ${window.endsOn}::date`;
}

function reportWhere(
  filters: ReportFilters,
  after?: ReportCursor,
  window: ReportRoundWindow | null = null,
): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (window) {
    // Completed during the round (backlog 8.7), by the completion's own record.
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "CourseCompletion" cc
      WHERE cc."userId" = cp."userId" AND cc."courseId" = cp."courseId" ${completionInWindow(window)}
    )`);
  }
  if (filters.courseId) conditions.push(Prisma.sql`cp."courseId" = ${filters.courseId}`);
  if (filters.district) conditions.push(Prisma.sql`u.district = ${filters.district}`);
  if (filters.clubNumber) {
    // Club numbers are stored without leading zeros since 2.2; older rows may still have them.
    conditions.push(
      Prisma.sql`ltrim(u."clubNumber", '0') = ltrim(${filters.clubNumber}::text, '0')`,
    );
  }
  if (filters.officerRole) {
    // Main or additional role.
    conditions.push(
      Prisma.sql`(u."officerRole" = ${filters.officerRole} OR ${filters.officerRole} = ANY(u."additionalOfficerRoles"))`,
    );
  }
  if (filters.status) {
    conditions.push(Prisma.sql`cp.status = ${filters.status}::"CourseProgressStatus"`);
  }
  if (after) {
    // Same columns, same order as the ORDER BY below.
    conditions.push(
      Prisma.sql`(u.name, u.id, c.title, c.id) > (${after.name}, ${after.userId}, ${after.courseTitle}, ${after.courseId})`,
    );
  }
  return conditions.length > 0
    ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
    : Prisma.empty;
}

/** How many report rows (enrolments) match the filters. */
export async function countReportRows(
  filters: ReportFilters,
  context?: ReportContext,
): Promise<number> {
  const { window } = context ?? (await reportContext(filters));
  const [result] = await prisma.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM "CourseProgress" cp
    JOIN "User" u ON u.id = cp."userId"
    ${reportWhere(filters, undefined, window)}
  `;
  return result?.count ?? 0;
}

/**
 * Report rows in order (learner name, then course title), either a page (`offset`) or the rows
 * after a keyset cursor (`after`, for walking the whole report in batches).
 *
 * Only the selected rows get their percent computed: per row, a lateral subquery sums the lesson
 * percents over the course's required lessons, left-joined to that learner's LessonProgress, so
 * no lesson progress is loaded into memory. The per-lesson expression is sqlLessonPercent in
 * src/lib/reports.ts (reading and quiz lessons: 100 when completed, else 0; videos: the same
 * double-precision maths and Math.round's halves-up rounding as getLessonPercent); toReportRow does the last step, Math.round(sum / count), as
 * computeCoursePercent does.
 */
export async function getReportRows(
  filters: ReportFilters,
  options: { limit: number; offset?: number; after?: ReportCursor; context?: ReportContext },
): Promise<ReportRow[]> {
  const context = options.context ?? (await reportContext(filters));
  const { window } = context;
  const rows = await prisma.$queryRaw<ReportDbRow[]>`
    WITH selected AS (
      SELECT cp.id, cp."userId", cp."courseId", u.name AS "sortName", c.title AS "sortTitle"
      FROM "CourseProgress" cp
      JOIN "User" u ON u.id = cp."userId"
      JOIN "Course" c ON c.id = cp."courseId"
      ${reportWhere(filters, options.after, window)}
      ORDER BY u.name, u.id, c.title, c.id
      LIMIT ${options.limit}
      OFFSET ${options.offset ?? 0}
    )
    SELECT
      cp.id AS "progressId",
      u.id AS "userId",
      u.name,
      u.email,
      u."memberNumber",
      u."clubNumber",
      u."clubName",
      u.district,
      u."officerRole",
      u."additionalOfficerRoles",
      c.id AS "courseId",
      c.title AS "courseTitle",
      cp.status,
      cp."createdAt" AS "enrolledAt",
      cp."updatedAt" AS "lastActivity",
      cp."completedAt",
      pct."lessonPercentSum",
      pct."requiredLessons",
      done."timesCompleted",
      done."lastCompletedAt",
      shown."completedAt" AS "shownCompletedAt",
      shown."clubNumber" AS "completionClubNumber",
      shown."clubName" AS "completionClubName",
      shown.district AS "completionDistrict",
      shown."officerRole" AS "completionOfficerRole",
      shown."additionalOfficerRoles" AS "completionAdditionalOfficerRoles"
    FROM selected s
    JOIN "CourseProgress" cp ON cp.id = s.id
    JOIN "User" u ON u.id = s."userId"
    JOIN "Course" c ON c.id = s."courseId"
    CROSS JOIN LATERAL (
      SELECT
        count(*)::int AS "requiredLessons",
        coalesce(sum(lesson.percent), 0)::int AS "lessonPercentSum"
      FROM (
        SELECT CASE
          WHEN l.type <> 'VIDEO' THEN CASE WHEN coalesce(lp.completed, false) THEN 100 ELSE 0 END
          WHEN l."durationSeconds" = 0 THEN 0
          ELSE least(100, floor(x.v) + CASE WHEN x.v - floor(x.v) >= 0.5 THEN 1 ELSE 0 END)
        END AS percent
        FROM "Lesson" l
        JOIN "Module" m ON m.id = l."moduleId"
        LEFT JOIN "LessonProgress" lp ON lp."lessonId" = l.id AND lp."userId" = s."userId"
        CROSS JOIN LATERAL (
          SELECT coalesce(lp."playedSeconds", 0)::float8
            / nullif(l."durationSeconds", 0)::float8 * 100::float8 AS v
        ) x
        WHERE m."courseId" = s."courseId" AND l.required
      ) lesson
    ) pct
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS "timesCompleted", max(cc."completedAt") AS "lastCompletedAt"
      FROM "CourseCompletion" cc
      WHERE cc."userId" = s."userId" AND cc."courseId" = s."courseId"
    ) done
    LEFT JOIN LATERAL (
      -- The completion the row shows: the latest, or the latest in the round filtered on.
      SELECT cc."completedAt", cc."clubNumber", cc."clubName", cc.district, cc."officerRole",
        cc."additionalOfficerRoles"
      FROM "CourseCompletion" cc
      WHERE cc."userId" = s."userId" AND cc."courseId" = s."courseId" ${completionInWindow(window)}
      ORDER BY cc."completedAt" DESC
      LIMIT 1
    ) shown ON true
    ORDER BY s."sortName", s."userId", s."sortTitle", s."courseId"
  `;
  return rows.map((row) =>
    toReportRow(row, {
      byRound: Boolean(window),
      roundOf: (completedAt) =>
        roundForCompletion(context.rounds, completedAt, context.timeZone)?.name ?? null,
    }),
  );
}

/** One page of the report and the total, for the reports panel. */
export async function getReportData(filters: ReportFilters, page = 1) {
  const context = await reportContext(filters);
  const total = await countReportRows(filters, context);
  const pagination = paginate(total, page, REPORT_PAGE_SIZE);
  const rows =
    total === 0
      ? []
      : await getReportRows(filters, {
          limit: pagination.pageSize,
          offset: pagination.offset,
          context,
        });
  return { rows, pagination };
}

export type ReportData = Awaited<ReturnType<typeof getReportData>>;

/** Every matching row, fetched a batch at a time in report order (the CSV export). */
export async function* iterateReportRows(
  filters: ReportFilters,
  batchSize = REPORT_CSV_BATCH_SIZE,
): AsyncGenerator<ReportRow[]> {
  let after: ReportCursor | undefined;
  const context = await reportContext(filters);
  for (;;) {
    const rows = await getReportRows(filters, { limit: batchSize, after, context });
    if (rows.length > 0) yield rows;
    if (rows.length < batchSize) return;
    after = cursorAfter(rows[rows.length - 1]);
  }
}

export async function ensureCourseProgress(userId: string, course: CourseWithContent) {
  const existing = await getUserCourseProgress(userId, course.id);
  if (existing) return existing;

  return prisma.courseProgress.create({
    data: {
      userId,
      courseId: course.id,
    },
    include: { attestation: true },
  });
}

/**
 * The stored file size of each uploaded (LOCAL) video lesson, by lesson id, for the data-use
 * label (src/lib/video-data.ts). Lessons whose video
 * isn't one of our uploads are left out (they use the streaming estimate).
 */
export async function loadVideoFileBytes(
  lessons: { id: string; type?: string; mediaType: LessonMediaType; videoUrl: string | null }[],
): Promise<Record<string, number>> {
  const names = new Map<string, string>();
  for (const lesson of lessons) {
    if (lesson.type && lesson.type !== "VIDEO") continue;
    if (lesson.mediaType !== "LOCAL") continue;
    const name = storedNameFromUrl(lesson.videoUrl);
    if (name) names.set(lesson.id, name);
  }
  if (names.size === 0) return {};
  const uploads = await prisma.upload.findMany({
    where: { storedName: { in: [...new Set(names.values())] } },
    select: { storedName: true, sizeBytes: true },
  });
  const sizeByName = new Map(uploads.map((upload) => [upload.storedName, upload.sizeBytes]));
  const bytes: Record<string, number> = {};
  for (const [lessonId, name] of names) {
    const size = sizeByName.get(name);
    if (size) bytes[lessonId] = size;
  }
  return bytes;
}
