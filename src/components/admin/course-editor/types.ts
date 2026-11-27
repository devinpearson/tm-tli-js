import type { LessonMediaType, LessonType } from "@prisma/client";

import type { CourseImpact } from "@/lib/course-editing";

export type QuizOptionRecord = { id: string; text: string; correct: boolean; sortOrder: number };

export type QuestionRecord = {
  id: string;
  prompt: string;
  explanation: string | null;
  allowMultiple: boolean;
  sortOrder: number;
  options: QuizOptionRecord[];
};

export type LessonRecord = {
  id: string;
  title: string;
  type: LessonType;
  /** READING: the Markdown text. QUIZ: the optional introduction. */
  body: string | null;
  passPercent: number;
  maxAttempts: number | null;
  /** QUIZ only; empty for other lessons. */
  questions: QuestionRecord[];
  mediaType: LessonMediaType;
  vimeoId: string | null;
  youtubeId: string | null;
  videoUrl: string | null;
  /** VIDEO lessons on this site's player: a WebVTT file, usually an upload. */
  captionsUrl: string | null;
  /** VIDEO lessons: the transcript in Markdown, shown under the player. */
  transcript: string | null;
  durationSeconds: number;
  sortOrder: number;
  required: boolean;
  resourceUrl: string | null;
  resourceLabel: string | null;
};

export type ModuleRecord = {
  id: string;
  title: string;
  description: string | null;
  resourceUrl: string | null;
  resourceLabel: string | null;
  sortOrder: number;
  lessons: LessonRecord[];
};

export type CourseSettings = {
  id: string;
  title: string;
  slug: string;
  objectives: string | null;
  estimatedMinutes: number;
  published: boolean;
  minWatchPercent: number;
  minTotalPlayedSeconds: number | null;
  requireAttestation: boolean;
  enforceSequence: boolean;
  officerTraining: boolean;
  /** Officer roles the course is recommended for; empty means everyone. */
  targetRoles: string[];
  /** Scheduled publish and unpublish instants (ISO 8601), or null. */
  publishAt: string | null;
  unpublishAt: string | null;
};

export type CourseRecord = CourseSettings & { modules: ModuleRecord[] };

/** What deleting the course, a module or a lesson would affect, read when the page loaded. */
export type EditorImpact = {
  course: CourseImpact;
  /** Learners with progress on any lesson of the module, by module id. */
  learnersByModule: Record<string, number>;
  /** Learners with progress on the lesson, by lesson id. */
  learnersByLesson: Record<string, number>;
};

/** Another course's modules, for "Copy a module from another course". */
export type CopySourceCourse = {
  id: string;
  title: string;
  modules: { id: string; title: string; lessons: number }[];
};
