import type { LessonMediaType } from "@prisma/client";

import type { CourseImpact } from "@/lib/course-editing";

export type LessonRecord = {
  id: string;
  title: string;
  mediaType: LessonMediaType;
  vimeoId: string | null;
  youtubeId: string | null;
  videoUrl: string | null;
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
