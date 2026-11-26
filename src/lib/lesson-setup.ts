/**
 * What an admin still has to do before learners can complete a lesson, per type. The editor
 * shows it on the lesson and counts the lessons that have one next to the Published checkbox.
 */
import type { LessonMediaType, LessonType } from "@prisma/client";

import { mediaValue } from "@/lib/lesson-media";
import { type QuestionDraft, quizProblem } from "@/lib/quiz";

export type LessonSetup = {
  type: LessonType;
  mediaType: LessonMediaType;
  vimeoId: string | null;
  youtubeId: string | null;
  videoUrl: string | null;
  durationSeconds: number;
  body: string | null;
  questions?: QuestionDraft[];
};

export function lessonSetupProblem(lesson: LessonSetup): string | null {
  if (lesson.type === "READING") {
    return lesson.body?.trim() ? null : "Write the reading: learners would see an empty page.";
  }
  if (lesson.type === "QUIZ") return quizProblem(lesson.questions ?? []);
  if (!mediaValue(lesson)) return "Add the video: learners will see no video.";
  if (lesson.durationSeconds <= 0) {
    return "Set the duration: without it learners can't complete this lesson.";
  }
  return null;
}
