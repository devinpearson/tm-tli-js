import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { completeCourse } from "@/lib/completions";
import { ATTESTATION_VERSION } from "@/lib/constants";
import { evaluateCourseCompletion, flattenLessons } from "@/lib/courses";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const attestationSchema = z.object({
  courseId: z.string(),
});

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { courseId } = attestationSchema.parse(body);
    const userId = session.user.id;

    const course = await prisma.course.findUnique({
      where: { id: courseId },
      include: {
        modules: {
          orderBy: { sortOrder: "asc" },
          include: { lessons: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });

    // A draft can't be completed, even by an admin previewing it.
    if (!course?.published) {
      return NextResponse.json({ error: "Course not found" }, { status: 404 });
    }

    if (!course.requireAttestation) {
      return NextResponse.json(
        { error: "This course does not require attestation." },
        { status: 400 },
      );
    }

    let courseProgress = await prisma.courseProgress.findUnique({
      where: { userId_courseId: { userId, courseId } },
      include: { attestation: true },
    });

    if (!courseProgress) {
      return NextResponse.json({ error: "Start the course before attesting." }, { status: 400 });
    }

    if (courseProgress.completedAt) {
      return NextResponse.json({ success: true, alreadyCompleted: true });
    }

    const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
    const lessonProgress = await prisma.lessonProgress.findMany({
      where: { userId, lessonId: { in: lessonIds } },
    });
    const progressMap = new Map(lessonProgress.map((item) => [item.lessonId, item]));

    const withoutAttestation = evaluateCourseCompletion(course, progressMap, {
      ...courseProgress,
      attestation: null,
    });

    // The attestation itself is what's being submitted, so it isn't one of the reasons to report.
    const outstanding = withoutAttestation.reasons.filter(
      (reason) => !reason.includes("attestation"),
    );
    if (outstanding.length > 0) {
      return NextResponse.json(
        {
          error: "Complete all required lessons before attesting.",
          reasons: outstanding,
        },
        { status: 400 },
      );
    }

    if (!courseProgress.attestation) {
      await prisma.attestation.create({
        data: {
          courseProgressId: courseProgress.id,
          statementVersion: ATTESTATION_VERSION,
        },
      });
    }

    courseProgress = await prisma.courseProgress.findUniqueOrThrow({
      where: { id: courseProgress.id },
      include: { attestation: true },
    });

    const evaluation = evaluateCourseCompletion(course, progressMap, courseProgress);
    if (evaluation.ready) {
      await completeCourse(courseProgress.id, userId, course.id);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    logger.error("Attestation failed", {
      route: "/api/attestation",
      method: "POST",
      userId: session.user.id,
      error,
    });
    return NextResponse.json({ error: "Unable to submit attestation" }, { status: 500 });
  }
}
