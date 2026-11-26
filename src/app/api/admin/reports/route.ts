import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, progressResetSummary, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { computeCoursePercent, flattenLessons } from "@/lib/courses";
import { csvFilename, csvStream } from "@/lib/csv";
import { prisma } from "@/lib/prisma";
import { getReportData, iterateReportRows } from "@/lib/queries";
import { parseReportQuery, REPORT_CSV_HEADERS, reportCsvValues } from "@/lib/reports";

/**
 * The progress report: one row per learner per enrolled course. JSON is one page
 * (`page`, 50 rows) with the total; `format=csv` streams every matching row in batches.
 * Filters: courseId, district, clubNumber, officerRole, status.
 */
export async function GET(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const { filters, page } = parseReportQuery(searchParams);

  if (searchParams.get("format") === "csv") {
    async function* batches() {
      for await (const rows of iterateReportRows(filters)) {
        yield rows.map(reportCsvValues);
      }
    }
    const date = new Date().toISOString().slice(0, 10);
    return new Response(csvStream(REPORT_CSV_HEADERS, batches()), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${csvFilename("tli-progress", date)}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(await getReportData(filters, page));
}

/**
 * Resets one learner's progress in one course: their CourseProgress (with its attestation) and
 * lesson progress go; completions on record (CourseCompletion) stay. The reset and its audit
 * entry are written in one transaction.
 */
export async function DELETE(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId");
  const courseId = searchParams.get("courseId");

  if (!userId || !courseId) {
    return NextResponse.json({ error: "userId and courseId are required" }, { status: 400 });
  }

  const result = await prisma.$transaction(async (tx) => {
    // One after another: an interactive transaction runs on a single connection.
    const actor = await findActor(tx, admin.id);
    const learner = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });
    const course = await tx.course.findUnique({
      where: { id: courseId },
      include: { modules: { include: { lessons: true } } },
    });
    const courseProgress = await tx.courseProgress.findUnique({
      where: { userId_courseId: { userId, courseId } },
      select: { status: true, completedAt: true },
    });
    const timesCompleted = await tx.courseCompletion.count({ where: { userId, courseId } });

    if (!actor) return { status: 403 as const, error: "Forbidden" };
    if (!learner) return { status: 404 as const, error: "Learner not found" };
    if (!course) return { status: 404 as const, error: "Course not found" };
    if (!courseProgress) {
      return { status: 404 as const, error: "This learner isn't enrolled in that course." };
    }

    const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
    const lessonProgress = await tx.lessonProgress.findMany({
      where: { userId, lessonId: { in: lessonIds } },
    });
    // A completed learner counts as 100% whatever lessons were added since.
    const percent = courseProgress.completedAt
      ? 100
      : computeCoursePercent(course, new Map(lessonProgress.map((item) => [item.lessonId, item])));

    await tx.attestation.deleteMany({ where: { courseProgress: { userId, courseId } } });
    await tx.lessonProgress.deleteMany({ where: { userId, lessonId: { in: lessonIds } } });
    await tx.courseProgress.deleteMany({ where: { userId, courseId } });
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.progressReset,
      targetUserId: learner.id,
      courseId: course.id,
      summary: progressResetSummary({
        learner,
        courseTitle: course.title,
        status: courseProgress.status,
        percent,
        timesCompleted,
      }),
    });
    return { status: 200 as const };
  });

  if (result.status !== 200) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ success: true });
}
