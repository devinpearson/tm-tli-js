import { type CourseProgress, type LessonProgress, Prisma } from "@prisma/client";
import type { CourseWithContent } from "@/lib/courses";
import { prisma } from "@/lib/prisma";
import {
  cursorAfter,
  paginate,
  REPORT_CSV_BATCH_SIZE,
  REPORT_PAGE_SIZE,
  type ReportCursor,
  type ReportDbRow,
  type ReportFilters,
  type ReportRow,
  toReportRow,
} from "@/lib/reports";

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

export async function getCourseAdmin(id: string) {
  return prisma.course.findUnique({
    where: { id },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
}

function reportWhere(filters: ReportFilters, after?: ReportCursor): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (filters.courseId) conditions.push(Prisma.sql`cp."courseId" = ${filters.courseId}`);
  if (filters.district) conditions.push(Prisma.sql`u.district = ${filters.district}`);
  if (filters.clubNumber) {
    // Club numbers are stored without leading zeros since 2.2; older rows may still have them.
    conditions.push(
      Prisma.sql`ltrim(u."clubNumber", '0') = ltrim(${filters.clubNumber}::text, '0')`,
    );
  }
  if (filters.officerRole) conditions.push(Prisma.sql`u."officerRole" = ${filters.officerRole}`);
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
export async function countReportRows(filters: ReportFilters): Promise<number> {
  const [result] = await prisma.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM "CourseProgress" cp
    JOIN "User" u ON u.id = cp."userId"
    ${reportWhere(filters)}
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
 * src/lib/reports.ts (same double-precision maths and Math.round's halves-up rounding as
 * getLessonPercent); toReportRow does the last step, Math.round(sum / count), as
 * computeCoursePercent does.
 */
export async function getReportRows(
  filters: ReportFilters,
  options: { limit: number; offset?: number; after?: ReportCursor },
): Promise<ReportRow[]> {
  const rows = await prisma.$queryRaw<ReportDbRow[]>`
    WITH selected AS (
      SELECT cp.id, cp."userId", cp."courseId", u.name AS "sortName", c.title AS "sortTitle"
      FROM "CourseProgress" cp
      JOIN "User" u ON u.id = cp."userId"
      JOIN "Course" c ON c.id = cp."courseId"
      ${reportWhere(filters, options.after)}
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
      c.id AS "courseId",
      c.title AS "courseTitle",
      cp.status,
      cp."createdAt" AS "enrolledAt",
      cp."updatedAt" AS "lastActivity",
      cp."completedAt",
      pct."lessonPercentSum",
      pct."requiredLessons",
      done."timesCompleted",
      done."lastCompletedAt"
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
    ORDER BY s."sortName", s."userId", s."sortTitle", s."courseId"
  `;
  return rows.map(toReportRow);
}

/** One page of the report and the total, for the reports panel. */
export async function getReportData(filters: ReportFilters, page = 1) {
  const total = await countReportRows(filters);
  const pagination = paginate(total, page, REPORT_PAGE_SIZE);
  const rows =
    total === 0
      ? []
      : await getReportRows(filters, { limit: pagination.pageSize, offset: pagination.offset });
  return { rows, pagination };
}

export type ReportData = Awaited<ReturnType<typeof getReportData>>;

/** Every matching row, fetched a batch at a time in report order (the CSV export). */
export async function* iterateReportRows(
  filters: ReportFilters,
  batchSize = REPORT_CSV_BATCH_SIZE,
): AsyncGenerator<ReportRow[]> {
  let after: ReportCursor | undefined;
  for (;;) {
    const rows = await getReportRows(filters, { limit: batchSize, after });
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
