import { CourseProgressStatus } from "@prisma/client";
import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getRetakeRound } from "@/lib/training-rounds";

/**
 * Starts an officer-training course again so it can count for the current training round.
 * Clears the learner's attestation and lesson progress for the course and resets its
 * CourseProgress; their CourseCompletion records (and certificates) are kept.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ courseId: string }> },
) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { courseId } = await params;

  try {
    const roundName = await getRetakeRound(userId, courseId);
    if (!roundName) {
      return NextResponse.json(
        {
          error:
            "This course can't be started again right now. Officer training can be retaken once per training round, after you've completed it in an earlier round.",
        },
        { status: 409 },
      );
    }

    const lessons = await prisma.lesson.findMany({
      where: { module: { courseId } },
      select: { id: true },
    });

    await prisma.$transaction([
      prisma.attestation.deleteMany({ where: { courseProgress: { userId, courseId } } }),
      prisma.lessonProgress.deleteMany({
        where: { userId, lessonId: { in: lessons.map((lesson) => lesson.id) } },
      }),
      prisma.courseProgress.updateMany({
        where: { userId, courseId },
        data: {
          status: CourseProgressStatus.NOT_STARTED,
          completedAt: null,
          totalPlayedSeconds: 0,
          lastLessonId: null,
        },
      }),
    ]);

    logger.info("Course restarted for a new round", {
      route: "/api/courses/[courseId]/retake",
      userId,
      courseId,
      roundName,
    });
    return NextResponse.json({ success: true, roundName });
  } catch (error) {
    logger.error("Restarting a course failed", {
      route: "/api/courses/[courseId]/retake",
      method: "POST",
      userId,
      courseId,
      error,
    });
    return NextResponse.json({ error: "Unable to restart the course." }, { status: 500 });
  }
}
