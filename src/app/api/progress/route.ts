import { CourseProgressStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { completeCourse } from "@/lib/completions";
import {
  evaluateCourseCompletion,
  flattenLessons,
  getLessonPercent,
  getLockedLessonIds,
  isLessonComplete,
} from "@/lib/courses";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { SEEK_BUFFER_SECONDS } from "@/lib/video-progress";
import { creditWatchTime, MAX_CREDIT_PER_REQUEST_SECONDS } from "@/lib/watch-credit";

const progressSchema = z.object({
  lessonId: z.string(),
  playedDelta: z.number().min(0).max(MAX_CREDIT_PER_REQUEST_SECONDS),
  currentPosition: z.number().min(0),
});

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { lessonId, playedDelta, currentPosition } = progressSchema.parse(body);

    const lesson = await prisma.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: {
          include: {
            course: {
              include: {
                modules: {
                  orderBy: { sortOrder: "asc" },
                  include: {
                    lessons: { orderBy: { sortOrder: "asc" } },
                  },
                },
              },
            },
          },
        },
      },
    });

    // An unpublished course answers like a missing one: learners can't open it, so nothing they
    // send for it counts.
    if (!lesson?.module.course.published) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }

    // Watch time is for videos. Reading and quiz lessons are completed through their own routes,
    // and a watch report must never overwrite what those recorded.
    if (lesson.type !== "VIDEO") {
      return NextResponse.json({ error: "This lesson isn't a video." }, { status: 400 });
    }

    const course = lesson.module.course;
    const userId = session.user.id;

    if (course.enforceSequence) {
      const courseLessonIds = flattenLessons(course).map((item) => item.id);
      const courseProgressRows = await prisma.lessonProgress.findMany({
        where: { userId, lessonId: { in: courseLessonIds } },
      });
      const locked = getLockedLessonIds(
        course,
        new Map(courseProgressRows.map((row) => [row.lessonId, row])),
      );
      if (locked.has(lessonId)) {
        return NextResponse.json(
          { error: "Finish the earlier lessons to unlock this one." },
          { status: 403 },
        );
      }
    }

    // The credit clock is the learner's newest progress row on any lesson, so playing several
    // lessons at once earns no more than playing one. See src/lib/watch-credit.ts for the rule.
    const [existingProgress, latestProgress] = await Promise.all([
      prisma.lessonProgress.findUnique({
        where: { userId_lessonId: { userId, lessonId } },
      }),
      prisma.lessonProgress.findFirst({
        where: { userId },
        orderBy: { updatedAt: "desc" },
        select: { updatedAt: true },
      }),
    ]);

    const now = new Date();
    const credit = creditWatchTime({
      previous: existingProgress,
      lastCreditAt: latestProgress?.updatedAt ?? null,
      playedDelta,
      currentPosition,
      durationSeconds: lesson.durationSeconds,
      now,
    });
    const newPlayedSeconds = credit.playedSeconds;
    const newMaxPosition = credit.maxPositionSeconds;

    const percentComplete = getLessonPercent(lesson, {
      playedSeconds: newPlayedSeconds,
    });
    const completed = isLessonComplete(
      lesson,
      { playedSeconds: newPlayedSeconds, completed: false },
      course.minWatchPercent,
    );

    await prisma.lessonProgress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: {
        userId,
        lessonId,
        playedSeconds: newPlayedSeconds,
        maxPositionSeconds: newMaxPosition,
        percentComplete,
        completed,
        updatedAt: credit.creditClock ?? now,
      },
      update: {
        playedSeconds: newPlayedSeconds,
        maxPositionSeconds: newMaxPosition,
        percentComplete,
        completed,
        // updatedAt is the credit clock, so it is always set here rather than left to Prisma.
        updatedAt: credit.creditClock ?? existingProgress?.updatedAt ?? now,
      },
    });

    const allLessons = flattenLessons(course);
    const lessonIds = allLessons.map((item) => item.id);
    const allLessonProgress = await prisma.lessonProgress.findMany({
      where: { userId, lessonId: { in: lessonIds } },
    });
    const progressMap = new Map(allLessonProgress.map((item) => [item.lessonId, item]));

    const totalPlayedSeconds = allLessonProgress.reduce((sum, item) => sum + item.playedSeconds, 0);

    let courseProgress = await prisma.courseProgress.findUnique({
      where: { userId_courseId: { userId, courseId: course.id } },
      include: { attestation: true },
    });

    if (!courseProgress) {
      courseProgress = await prisma.courseProgress.create({
        data: {
          userId,
          courseId: course.id,
          status: CourseProgressStatus.IN_PROGRESS,
          lastLessonId: lessonId,
          totalPlayedSeconds,
        },
        include: { attestation: true },
      });
    } else if (!courseProgress.completedAt) {
      // Conditional: a request completing the course at the same moment must not be overwritten
      // back to IN_PROGRESS by this one.
      await prisma.courseProgress.updateMany({
        where: { id: courseProgress.id, completedAt: null },
        data: {
          status: CourseProgressStatus.IN_PROGRESS,
          lastLessonId: lessonId,
          totalPlayedSeconds,
        },
      });
      courseProgress = await prisma.courseProgress.findUniqueOrThrow({
        where: { id: courseProgress.id },
        include: { attestation: true },
      });
    }

    if (!courseProgress.completedAt) {
      const evaluation = evaluateCourseCompletion(course, progressMap, courseProgress);
      if (evaluation.ready) {
        await completeCourse(courseProgress.id, userId, course.id);
        courseProgress = await prisma.courseProgress.findUniqueOrThrow({
          where: { id: courseProgress.id },
          include: { attestation: true },
        });
      }
    }

    return NextResponse.json({
      lessonProgress: {
        playedSeconds: newPlayedSeconds,
        maxPositionSeconds: newMaxPosition,
        percentComplete,
        completed,
      },
      creditedSeconds: credit.creditedSeconds,
      carryOverSeconds: credit.carryOverSeconds,
      courseProgress: {
        status: courseProgress.status,
        completedAt: courseProgress.completedAt,
        totalPlayedSeconds: courseProgress.totalPlayedSeconds,
      },
      maxAllowedSeek: newMaxPosition + SEEK_BUFFER_SECONDS,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid progress payload" }, { status: 400 });
    }

    logger.error("Saving progress failed", {
      route: "/api/progress",
      method: "POST",
      userId: session.user.id,
      error,
    });
    return NextResponse.json({ error: "Unable to save progress" }, { status: 500 });
  }
}
