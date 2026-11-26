import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import {
  findLessonWithCourse,
  isLessonLockedFor,
  LOCKED_MESSAGE,
  updateCourseAfterLesson,
} from "@/lib/lesson-activity";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

/**
 * POST /api/lessons/[lessonId]/read: the learner marks a reading lesson as read, which completes
 * it (LessonProgress.completed). Like /api/progress: 404 for a lesson in an unpublished course
 * (so an admin's preview records nothing), 403 while the course's sequence keeps it locked.
 * Marking it again changes nothing. Completes the course when this was the last requirement.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ lessonId: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const userId = session.user.id;
  const { lessonId } = await params;

  try {
    const lesson = await findLessonWithCourse(lessonId);
    if (!lesson?.module.course.published) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }
    if (lesson.type !== "READING") {
      return NextResponse.json({ error: "This lesson isn't a reading." }, { status: 400 });
    }
    const course = lesson.module.course;
    if (await isLessonLockedFor(course, userId, lessonId)) {
      return NextResponse.json({ error: LOCKED_MESSAGE }, { status: 403 });
    }

    await prisma.lessonProgress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId, completed: true, percentComplete: 100 },
      update: { completed: true, percentComplete: 100 },
    });
    const { courseCompleted, completedAt } = await updateCourseAfterLesson(
      course,
      userId,
      lessonId,
    );

    return NextResponse.json({ completed: true, courseCompleted, courseCompletedAt: completedAt });
  } catch (error) {
    logger.error("Marking a reading lesson read failed", {
      route: "/api/lessons/[lessonId]/read",
      method: "POST",
      userId,
      lessonId,
      error,
    });
    return NextResponse.json({ error: "Unable to save that the lesson was read" }, { status: 500 });
  }
}
