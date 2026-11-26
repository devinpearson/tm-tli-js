import { CourseProgressStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import {
  evaluateCourseCompletion,
  flattenLessons,
  getLessonPercent,
  isLessonComplete,
} from "@/lib/courses";
import { prisma } from "@/lib/prisma";

const progressSchema = z.object({
  lessonId: z.string(),
  playedDelta: z.number().min(0).max(30),
  currentPosition: z.number().min(0),
});

const SEEK_BUFFER_SECONDS = 5;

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

    if (!lesson) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }

    const course = lesson.module.course;
    const userId = session.user.id;

    const existingProgress = await prisma.lessonProgress.findUnique({
      where: { userId_lessonId: { userId, lessonId } },
    });

    const newMaxPosition = Math.max(
      existingProgress?.maxPositionSeconds ?? 0,
      Math.min(currentPosition, lesson.durationSeconds || currentPosition),
    );

    const newPlayedSeconds = Math.min(
      lesson.durationSeconds || Number.MAX_SAFE_INTEGER,
      Math.max(
        (existingProgress?.playedSeconds ?? 0) + playedDelta,
        lesson.durationSeconds > 0 && currentPosition >= lesson.durationSeconds - 0.25
          ? lesson.durationSeconds
          : 0,
      ),
    );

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
      },
      update: {
        playedSeconds: newPlayedSeconds,
        maxPositionSeconds: newMaxPosition,
        percentComplete,
        completed,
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
      courseProgress = await prisma.courseProgress.update({
        where: { id: courseProgress.id },
        data: {
          status: CourseProgressStatus.IN_PROGRESS,
          lastLessonId: lessonId,
          totalPlayedSeconds,
        },
        include: { attestation: true },
      });
    }

    if (!courseProgress.completedAt) {
      const evaluation = evaluateCourseCompletion(course, progressMap, courseProgress);
      if (evaluation.ready) {
        courseProgress = await prisma.courseProgress.update({
          where: { id: courseProgress.id },
          data: {
            status: CourseProgressStatus.COMPLETED,
            completedAt: new Date(),
          },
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

    console.error("Progress error:", error);
    return NextResponse.json({ error: "Unable to save progress" }, { status: 500 });
  }
}
