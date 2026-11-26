/**
 * What the learner routes for reading and quiz lessons share with /api/progress: finding the
 * lesson in a published course, the sequence lock, and updating the course afterwards (status,
 * last lesson, and completing it once every requirement is met). The rules themselves are in
 * src/lib/courses.ts.
 */
import { CourseProgressStatus } from "@prisma/client";

import { completeCourse } from "@/lib/completions";
import {
  type CourseWithContent,
  evaluateCourseCompletion,
  flattenLessons,
  getLockedLessonIds,
} from "@/lib/courses";
import { prisma } from "@/lib/prisma";
import {
  bestAttempt,
  feedbackFor,
  gradeQuiz,
  normalizeAnswers,
  parseStoredAnswers,
  revealAnswers,
  toPublicQuestions,
} from "@/lib/quiz";

/** The lesson with its course (modules and lessons in order), or null when it doesn't exist. */
export async function findLessonWithCourse(lessonId: string) {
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

/**
 * Whether the course's sequence keeps this lesson closed to the learner. As on the lesson page,
 * nothing is locked once they've completed the course.
 */
export async function isLessonLockedFor(
  course: CourseWithContent,
  userId: string,
  lessonId: string,
): Promise<boolean> {
  if (!course.enforceSequence) return false;
  const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
  const [rows, courseProgress] = await Promise.all([
    prisma.lessonProgress.findMany({ where: { userId, lessonId: { in: lessonIds } } }),
    prisma.courseProgress.findUnique({
      where: { userId_courseId: { userId, courseId: course.id } },
      select: { completedAt: true },
    }),
  ]);
  if (courseProgress?.completedAt) return false;
  return getLockedLessonIds(course, new Map(rows.map((row) => [row.lessonId, row]))).has(lessonId);
}

export const LOCKED_MESSAGE = "Finish the earlier lessons to unlock this one.";

/**
 * After a lesson's progress changed: marks the course in progress with this as the last lesson
 * (unless it's already completed), then completes it if every requirement is now met. Returns
 * whether this call completed the course.
 */
export async function updateCourseAfterLesson(
  course: CourseWithContent,
  userId: string,
  lessonId: string,
): Promise<{ courseCompleted: boolean; completedAt: Date | null }> {
  const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
  const rows = await prisma.lessonProgress.findMany({
    where: { userId, lessonId: { in: lessonIds } },
  });
  const progressMap = new Map(rows.map((row) => [row.lessonId, row]));
  const totalPlayedSeconds = rows.reduce((sum, row) => sum + row.playedSeconds, 0);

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
    // Only while still not completed: a request finishing the course at the same moment must
    // not have its COMPLETED status put back to IN_PROGRESS.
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

  if (courseProgress.completedAt) {
    return { courseCompleted: false, completedAt: courseProgress.completedAt };
  }
  if (!evaluateCourseCompletion(course, progressMap, courseProgress).ready) {
    return { courseCompleted: false, completedAt: null };
  }
  const courseCompleted = await completeCourse(courseProgress.id, userId, course.id);
  const after = await prisma.courseProgress.findUniqueOrThrow({
    where: { id: courseProgress.id },
    select: { completedAt: true },
  });
  return { courseCompleted, completedAt: after.completedAt };
}

/**
 * A quiz as the lesson page shows it to one learner: the questions without their answers, the
 * attempts used, the best result, and the latest attempt graded again for its feedback (shown
 * when they come back). `userId` null (an admin's preview) reads no attempts.
 */
export async function getQuizStateFor(
  lesson: { id: string; passPercent: number; maxAttempts: number | null },
  userId: string | null,
) {
  const [questions, attempts] = await Promise.all([
    prisma.quizQuestion.findMany({ where: { lessonId: lesson.id }, include: { options: true } }),
    userId
      ? prisma.quizAttempt.findMany({
          where: { userId, lessonId: lesson.id },
          orderBy: { createdAt: "asc" },
        })
      : Promise.resolve([]),
  ]);
  const best = bestAttempt(attempts);
  const latest = attempts.at(-1) ?? null;
  const passedEver = attempts.some((attempt) => attempt.passed);
  const reveal = revealAnswers({
    passedEver,
    maxAttempts: lesson.maxAttempts,
    attemptsUsed: attempts.length,
  });
  const latestGrade = latest
    ? gradeQuiz(
        questions,
        normalizeAnswers(questions, parseStoredAnswers(latest.answers)),
        lesson.passPercent,
      )
    : null;
  return {
    questions: toPublicQuestions(questions),
    attemptsUsed: attempts.length,
    best: best ? { scorePercent: best.scorePercent, passed: passedEver } : null,
    lastResult:
      latest && latestGrade
        ? {
            // The score as it was graded then; the feedback against the questions as they are now.
            scorePercent: latest.scorePercent,
            passed: latest.passed,
            correctCount: latestGrade.correctCount,
            questionCount: latestGrade.questionCount,
            reveal,
            results: feedbackFor(latestGrade, reveal),
          }
        : null,
  };
}
