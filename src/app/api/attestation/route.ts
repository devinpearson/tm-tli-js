import { CourseProgressStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { ATTESTATION_VERSION } from "@/lib/constants";
import { evaluateCourseCompletion, flattenLessons } from "@/lib/courses";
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

    if (!course) {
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

    if (withoutAttestation.reasons.some((reason) => !reason.includes("attestation"))) {
      return NextResponse.json(
        {
          error: "Complete all required lessons before attesting.",
          reasons: withoutAttestation.reasons,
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
      await prisma.courseProgress.update({
        where: { id: courseProgress.id },
        data: {
          status: CourseProgressStatus.COMPLETED,
          completedAt: new Date(),
        },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    console.error("Attestation error:", error);
    return NextResponse.json({ error: "Unable to submit attestation" }, { status: 500 });
  }
}
