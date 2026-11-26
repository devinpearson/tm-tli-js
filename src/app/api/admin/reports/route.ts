import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { computeCoursePercent, flattenLessons, formatStatus } from "@/lib/courses";
import { prisma } from "@/lib/prisma";
import { getReportData } from "@/lib/queries";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

export async function GET(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const courseId = searchParams.get("courseId") ?? undefined;
  const district = searchParams.get("district") ?? undefined;
  const clubNumber = searchParams.get("clubNumber") ?? undefined;
  const officerRole = searchParams.get("officerRole") ?? undefined;
  const status = searchParams.get("status") ?? undefined;
  const format = searchParams.get("format");

  const users = await getReportData({
    courseId,
    district,
    clubNumber,
    officerRole,
    status,
  });

  let course = null;
  if (courseId) {
    course = await prisma.course.findUnique({
      where: { id: courseId },
      include: {
        modules: {
          orderBy: { sortOrder: "asc" },
          include: { lessons: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });
  }

  const rows = users.map((user) => {
    const progress = courseId
      ? user.courseProgress.find((item) => item.courseId === courseId)
      : user.courseProgress[0];

    const lessonProgressMap = new Map(user.lessonProgress.map((item) => [item.lessonId, item]));

    const percent =
      course && courseId
        ? computeCoursePercent(course, lessonProgressMap)
        : progress
          ? progress.status === "COMPLETED"
            ? 100
            : 0
          : 0;

    return {
      name: user.name,
      memberNumber: user.memberNumber,
      email: user.email,
      clubNumber: user.clubNumber ?? "",
      district: user.district ?? "",
      officerRole: user.officerRole ?? "",
      status: progress?.status ?? "NOT_STARTED",
      statusLabel: formatStatus(progress?.status ?? "NOT_STARTED"),
      percent,
      lastActivity: progress?.updatedAt ?? user.createdAt,
      completedAt: progress?.completedAt,
      courseTitle: progress?.course.title ?? course?.title ?? "",
    };
  });

  if (format === "csv") {
    const headers = [
      "Name",
      "Member Number",
      "Email",
      "Club",
      "District",
      "Role",
      "Course",
      "Status",
      "Percent",
      "Last Activity",
      "Completed At",
    ];

    const csvLines = [
      headers.join(","),
      ...rows.map((row) =>
        [
          row.name,
          row.memberNumber,
          row.email,
          row.clubNumber,
          row.district,
          row.officerRole,
          row.courseTitle,
          row.statusLabel,
          row.percent,
          new Date(row.lastActivity).toISOString(),
          row.completedAt ? new Date(row.completedAt).toISOString() : "",
        ]
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(","),
      ),
    ];

    return new NextResponse(csvLines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="tli-progress-report.csv"',
      },
    });
  }

  return NextResponse.json(rows);
}

export async function DELETE(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId");
  const courseId = searchParams.get("courseId");

  if (!userId || !courseId) {
    return NextResponse.json({ error: "userId and courseId are required" }, { status: 400 });
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      modules: { include: { lessons: true } },
    },
  });

  if (!course) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  const lessonIds = flattenLessons(course).map((lesson) => lesson.id);

  await prisma.$transaction([
    prisma.attestation.deleteMany({
      where: {
        courseProgress: { userId, courseId },
      },
    }),
    prisma.lessonProgress.deleteMany({
      where: { userId, lessonId: { in: lessonIds } },
    }),
    prisma.courseProgress.deleteMany({
      where: { userId, courseId },
    }),
  ]);

  return NextResponse.json({ success: true });
}
