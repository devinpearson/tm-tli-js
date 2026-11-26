import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  findLessonWithCourse,
  isLessonLockedFor,
  LOCKED_MESSAGE,
  updateCourseAfterLesson,
} from "@/lib/lesson-activity";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  attemptsRemaining,
  feedbackFor,
  gradeQuiz,
  normalizeAnswers,
  revealAnswers,
} from "@/lib/quiz";

const submitSchema = z.object({
  answers: z
    .record(z.string().max(64), z.array(z.string().max(64)).max(20))
    .refine((answers) => Object.keys(answers).length <= 200, "Too many answers"),
});

/**
 * POST /api/lessons/[lessonId]/quiz `{ answers: { [questionId]: optionId[] } }`: submits an
 * attempt. The server grades it (src/lib/quiz.ts), stores a QuizAttempt with the chosen option
 * ids, and keeps the best score in LessonProgress.percentComplete; a pass completes the lesson
 * (and stays completed if a later attempt fails), and the course when that was the last
 * requirement.
 *
 * 404 for a lesson in an unpublished course (an admin previewing it gets the grade back, with
 * `preview: true`, and nothing is stored), 403 while the sequence keeps it locked, 409 when every
 * allowed attempt is used. Correct options are only in the answer once the learner has passed or
 * has no attempts left (revealAnswers); explanations always are.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ lessonId: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const userId = session.user.id;
  const { lessonId } = await params;

  const parsed = submitSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Send your answers." }, { status: 400 });
  }

  try {
    const lesson = await findLessonWithCourse(lessonId);
    if (!lesson) return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    const course = lesson.module.course;
    const preview = !course.published;
    if (preview && !(await requireAdmin(session))) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }
    if (lesson.type !== "QUIZ") {
      return NextResponse.json({ error: "This lesson isn't a quiz." }, { status: 400 });
    }

    const questions = await prisma.quizQuestion.findMany({
      where: { lessonId },
      include: { options: true },
    });
    if (questions.length === 0) {
      return NextResponse.json({ error: "This quiz has no questions yet." }, { status: 400 });
    }
    const answers = normalizeAnswers(questions, parsed.data.answers);
    const grade = gradeQuiz(questions, answers, lesson.passPercent);

    if (preview) {
      return NextResponse.json({
        preview: true,
        scorePercent: grade.scorePercent,
        passed: grade.passed,
        correctCount: grade.correctCount,
        questionCount: grade.questionCount,
        passPercent: lesson.passPercent,
        reveal: true,
        results: feedbackFor(grade, true),
        attemptsUsed: 0,
        attemptsRemaining: lesson.maxAttempts,
        best: { scorePercent: grade.scorePercent, passed: grade.passed },
        lessonCompleted: false,
        courseCompleted: false,
      });
    }

    if (await isLessonLockedFor(course, userId, lessonId)) {
      return NextResponse.json({ error: LOCKED_MESSAGE }, { status: 403 });
    }

    // One attempt at a time per learner and quiz, so two quick submits can't both slip under
    // the attempt limit.
    const saved = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quiz:${userId}:${lessonId}`}))`;
      const used = await tx.quizAttempt.count({ where: { userId, lessonId } });
      if (attemptsRemaining(lesson.maxAttempts, used) === 0) return null;
      await tx.quizAttempt.create({
        data: {
          userId,
          lessonId,
          scorePercent: grade.scorePercent,
          passed: grade.passed,
          answers,
        },
      });
      const existing = await tx.lessonProgress.findUnique({
        where: { userId_lessonId: { userId, lessonId } },
      });
      const completed = (existing?.completed ?? false) || grade.passed;
      const best = Math.max(existing?.percentComplete ?? 0, grade.scorePercent);
      await tx.lessonProgress.upsert({
        where: { userId_lessonId: { userId, lessonId } },
        create: { userId, lessonId, completed, percentComplete: best },
        update: { completed, percentComplete: best },
      });
      return { attemptsUsed: used + 1, completed, best };
    });

    if (!saved) {
      return NextResponse.json(
        { error: "You've used every attempt allowed for this quiz." },
        { status: 409 },
      );
    }

    const { courseCompleted } = await updateCourseAfterLesson(course, userId, lessonId);
    logger.info("Quiz attempt recorded", {
      route: "/api/lessons/[lessonId]/quiz",
      userId,
      lessonId,
      scorePercent: grade.scorePercent,
      passed: grade.passed,
      attemptsUsed: saved.attemptsUsed,
      lessonCompleted: saved.completed,
    });
    const reveal = revealAnswers({
      passedEver: saved.completed,
      maxAttempts: lesson.maxAttempts,
      attemptsUsed: saved.attemptsUsed,
    });

    return NextResponse.json({
      preview: false,
      scorePercent: grade.scorePercent,
      passed: grade.passed,
      correctCount: grade.correctCount,
      questionCount: grade.questionCount,
      passPercent: lesson.passPercent,
      reveal,
      results: feedbackFor(grade, reveal),
      attemptsUsed: saved.attemptsUsed,
      attemptsRemaining: attemptsRemaining(lesson.maxAttempts, saved.attemptsUsed),
      best: { scorePercent: saved.best, passed: saved.completed },
      lessonCompleted: saved.completed,
      courseCompleted,
    });
  } catch (error) {
    logger.error("Submitting a quiz failed", {
      route: "/api/lessons/[lessonId]/quiz",
      method: "POST",
      userId,
      lessonId,
      error,
    });
    return NextResponse.json({ error: "Unable to submit the quiz" }, { status: 500 });
  }
}
