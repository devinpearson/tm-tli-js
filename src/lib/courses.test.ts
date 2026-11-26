import { describe, expect, test } from "bun:test";
import type { CourseProgress, Lesson, LessonProgress } from "@prisma/client";

import {
  type CourseWithContent,
  computeCoursePercent,
  evaluateCourseCompletion,
  flattenLessons,
  formatEstimatedDuration,
  getContinueTarget,
  getEstimatedDurationLabel,
  getLessonPercent,
  getLockedLessonIds,
  getNextLesson,
  isLessonComplete,
} from "./courses";

const now = new Date("2026-11-26T00:00:00Z");

function lesson(id: string, overrides: Partial<Lesson> = {}): Lesson {
  return {
    id,
    moduleId: "m1",
    title: `Lesson ${id}`,
    mediaType: "LOCAL",
    vimeoId: null,
    youtubeId: null,
    videoUrl: "/videos/lesson.mp4",
    durationSeconds: 100,
    sortOrder: 0,
    required: true,
    resourceUrl: null,
    resourceLabel: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function progress(lessonId: string, playedSeconds: number, completed = false): LessonProgress {
  return {
    id: `p-${lessonId}`,
    userId: "u1",
    lessonId,
    playedSeconds,
    maxPositionSeconds: playedSeconds,
    percentComplete: 0,
    completed,
    updatedAt: now,
  };
}

function course(overrides: Partial<CourseWithContent> = {}): CourseWithContent {
  return {
    id: "c1",
    title: "Club Officer Essentials",
    slug: "club-officer-essentials",
    objectives: null,
    estimatedMinutes: 0,
    published: true,
    minWatchPercent: 90,
    minTotalPlayedSeconds: null,
    requireAttestation: true,
    enforceSequence: false,
    officerTraining: false,
    createdAt: now,
    updatedAt: now,
    modules: [
      {
        id: "m2",
        courseId: "c1",
        title: "Second",
        description: null,
        resourceUrl: null,
        resourceLabel: null,
        sortOrder: 1,
        createdAt: now,
        updatedAt: now,
        lessons: [lesson("c", { moduleId: "m2" })],
      },
      {
        id: "m1",
        courseId: "c1",
        title: "First",
        description: null,
        resourceUrl: null,
        resourceLabel: null,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
        lessons: [lesson("b", { sortOrder: 1 }), lesson("a", { sortOrder: 0, required: false })],
      },
    ],
    ...overrides,
  };
}

function courseProgress(overrides: Partial<CourseProgress> = {}): CourseProgress {
  return {
    id: "cp1",
    userId: "u1",
    courseId: "c1",
    status: "IN_PROGRESS",
    lastLessonId: null,
    totalPlayedSeconds: 0,
    lastReminderAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("flattenLessons", () => {
  test("orders lessons by module, then by lesson sort order", () => {
    expect(flattenLessons(course()).map((l) => l.id)).toEqual(["a", "b", "c"]);
  });
});

describe("lesson progress", () => {
  test("percent is capped at 100 and is 0 without a duration", () => {
    expect(getLessonPercent(lesson("a"), progress("a", 45))).toBe(45);
    expect(getLessonPercent(lesson("a"), progress("a", 500))).toBe(100);
    expect(getLessonPercent(lesson("a", { durationSeconds: 0 }), progress("a", 50))).toBe(0);
    expect(getLessonPercent(lesson("a"), null)).toBe(0);
  });

  test("a lesson is complete when flagged or when the watch threshold is met", () => {
    expect(isLessonComplete(lesson("a"), null, 90)).toBe(false);
    expect(isLessonComplete(lesson("a"), progress("a", 89), 90)).toBe(false);
    expect(isLessonComplete(lesson("a"), progress("a", 90), 90)).toBe(true);
    expect(isLessonComplete(lesson("a"), progress("a", 0, true), 90)).toBe(true);
  });
});

describe("course progress", () => {
  test("course percent averages required lessons only", () => {
    const map = new Map([
      ["a", progress("a", 100)],
      ["b", progress("b", 50)],
    ]);
    expect(computeCoursePercent(course(), map)).toBe(25);
  });

  test("next lesson skips optional and completed lessons", () => {
    const map = new Map([["b", progress("b", 100)]]);
    expect(getNextLesson(course(), map, 90)?.id).toBe("c");
  });

  test("continue target prefers the last lesson watched, and is null once completed", () => {
    const map = new Map<string, LessonProgress>();
    expect(getContinueTarget(course(), courseProgress({ lastLessonId: "c" }), map)?.id).toBe("c");
    expect(getContinueTarget(course(), null, map)?.id).toBe("b");
    expect(getContinueTarget(course(), courseProgress({ status: "COMPLETED" }), map)).toBeNull();
  });
});

describe("evaluateCourseCompletion", () => {
  const watchedAll = new Map([
    ["b", progress("b", 100)],
    ["c", progress("c", 95)],
  ]);

  test("lists every unmet requirement", () => {
    const result = evaluateCourseCompletion(
      course({ minTotalPlayedSeconds: 300 }),
      new Map(),
      courseProgress(),
    );
    expect(result.ready).toBe(false);
    expect(result.reasons).toEqual([
      'Lesson "Lesson b" has not met the watch requirement.',
      'Lesson "Lesson c" has not met the watch requirement.',
      "Total watch time requirement not met.",
      "Course attestation is required.",
    ]);
  });

  test("is ready once lessons are watched and the attestation is given", () => {
    const result = evaluateCourseCompletion(course(), watchedAll, {
      totalPlayedSeconds: 195,
      attestation: { id: "att1" },
    });
    expect(result).toEqual({ ready: true, reasons: [] });
  });

  test("does not need an attestation when the course doesn't require one", () => {
    const result = evaluateCourseCompletion(course({ requireAttestation: false }), watchedAll, {
      totalPlayedSeconds: 0,
    });
    expect(result.ready).toBe(true);
  });
});

describe("durations", () => {
  test("formats seconds and minutes", () => {
    expect(formatEstimatedDuration(0)).toBe("Duration not set");
    expect(formatEstimatedDuration(1)).toBe("1 second");
    expect(formatEstimatedDuration(45)).toBe("45 seconds");
    expect(formatEstimatedDuration(61)).toBe("2 minutes");
  });

  test("falls back to the course estimate when lessons have no duration", () => {
    const noDurations = course();
    for (const m of noDurations.modules) for (const l of m.lessons) l.durationSeconds = 0;
    expect(getEstimatedDurationLabel({ ...noDurations, estimatedMinutes: 1 })).toBe("1 minute");
    expect(getEstimatedDurationLabel(course())).toBe("5 minutes");
  });
});

describe("getLockedLessonIds", () => {
  // Order: a (optional), b (required), c (required, next module).
  const sequenced = () => course({ enforceSequence: true });

  test("locks nothing when the course doesn't enforce its sequence", () => {
    expect(getLockedLessonIds(course(), new Map()).size).toBe(0);
  });

  test("locks every lesson after the first unfinished required lesson", () => {
    expect([...getLockedLessonIds(sequenced(), new Map())]).toEqual(["c"]);
  });

  test("an optional lesson doesn't hold the next one back", () => {
    const map = new Map([["b", progress("b", 95)]]);
    expect(getLockedLessonIds(sequenced(), map).size).toBe(0);
  });

  test("a partly watched required lesson still locks what follows", () => {
    const map = new Map([["b", progress("b", 50)]]);
    expect([...getLockedLessonIds(sequenced(), map)]).toEqual(["c"]);
  });

  test("continue skips a last-opened lesson that is locked", () => {
    const target = getContinueTarget(sequenced(), courseProgress({ lastLessonId: "c" }), new Map());
    expect(target?.id).toBe("b");
  });

  test("lessons the learner already started stay open", () => {
    const map = new Map([["c", progress("c", 10)]]);
    expect(getLockedLessonIds(sequenced(), map).size).toBe(0);
  });
});
