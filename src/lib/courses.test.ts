import { describe, expect, test } from "bun:test";
import type { CourseProgress, Lesson, LessonProgress } from "@prisma/client";

import {
  type CourseWithContent,
  computeCoursePercent,
  countWords,
  courseNextStepText,
  estimatedDurationSource,
  evaluateCourseCompletion,
  flattenLessons,
  formatEstimatedDuration,
  getContinueTarget,
  getCourseDurationSeconds,
  getEstimatedDurationLabel,
  getLearnerCourseState,
  getLessonPercent,
  getLockedLessonIds,
  getNextLesson,
  getOutstandingRequirements,
  isLessonComplete,
  lessonLengthLabel,
  lessonStatusLabel,
  QUIZ_ESTIMATE_SECONDS,
  readingTimeSeconds,
  withoutReadingText,
} from "./courses";

const now = new Date("2026-11-26T00:00:00Z");

function lesson(id: string, overrides: Partial<Lesson> = {}): Lesson {
  return {
    id,
    moduleId: "m1",
    title: `Lesson ${id}`,
    type: "VIDEO",
    captionsUrl: null,
    transcript: null,
    body: null,
    passPercent: 80,
    maxAttempts: null,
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
    announcedAt: null,
    announcedByName: null,
    objectives: null,
    estimatedMinutes: 0,
    published: true,
    minWatchPercent: 90,
    minTotalPlayedSeconds: null,
    requireAttestation: true,
    enforceSequence: false,
    officerTraining: false,
    targetRoles: [],
    publishAt: null,
    unpublishAt: null,
    copiedFromId: null,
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

describe("getLearnerCourseState", () => {
  const completedAt = new Date("2026-11-20T00:00:00Z");

  test("not started without a progress row", () => {
    expect(getLearnerCourseState(course(), null, new Map())).toEqual({
      status: "NOT_STARTED",
      percent: 0,
      completed: false,
      completedAt: null,
      changedSinceCompletion: [],
    });
  });

  test("in progress is measured against the course as it is now", () => {
    const state = getLearnerCourseState(
      course(),
      courseProgress({ status: "IN_PROGRESS" }),
      new Map([["b", progress("b", 100)]]),
    );
    expect(state).toMatchObject({ status: "IN_PROGRESS", percent: 50, completed: false });
  });

  test("completed stays completed at 100% after a required lesson is added", () => {
    const added = lesson("d", { createdAt: new Date("2026-11-25T00:00:00Z") });
    const changed = course();
    changed.modules[0].lessons.push(added);
    const state = getLearnerCourseState(
      changed,
      courseProgress({ status: "COMPLETED", completedAt }),
      new Map([
        ["b", progress("b", 100)],
        ["c", progress("c", 100)],
      ]),
    );
    expect(state.status).toBe("COMPLETED");
    expect(state.percent).toBe(100);
    expect(state.completed).toBe(true);
    expect(state.completedAt).toEqual(completedAt);
    expect(state.changedSinceCompletion.map((item) => item.id)).toEqual(["d"]);
    // Without the protection the same learner would be at 67%.
    expect(
      computeCoursePercent(
        changed,
        new Map([
          ["b", progress("b", 100)],
          ["c", progress("c", 100)],
        ]),
      ),
    ).toBe(67);
  });

  test("a raised watch requirement doesn't undo a completion either", () => {
    const state = getLearnerCourseState(
      course({ minWatchPercent: 100 }),
      courseProgress({ status: "COMPLETED", completedAt }),
      new Map([
        ["b", progress("b", 95)],
        ["c", progress("c", 100)],
      ]),
    );
    expect(state).toMatchObject({ status: "COMPLETED", percent: 100 });
    expect(state.changedSinceCompletion.map((item) => item.id)).toEqual(["b"]);
  });

  test("a COMPLETED status without completedAt is treated as in progress", () => {
    const state = getLearnerCourseState(
      course(),
      courseProgress({ status: "COMPLETED", completedAt: null }),
      new Map(),
    );
    expect(state).toMatchObject({ status: "IN_PROGRESS", completed: false, percent: 0 });
  });
});

function typedCourse(lessons: Lesson[], overrides: Partial<CourseWithContent> = {}) {
  const base = course(overrides);
  return { ...base, modules: [{ ...base.modules[1], lessons }] };
}

describe("reading and quiz lessons", () => {
  const reading = lesson("r", { type: "READING", body: "Some words.", durationSeconds: 0 });
  const quiz = lesson("q", { type: "QUIZ", durationSeconds: 0 });

  test("count 100 only once completed (read; passed), whatever was played", () => {
    for (const item of [reading, quiz]) {
      expect(getLessonPercent(item, null)).toBe(0);
      expect(getLessonPercent(item, progress(item.id, 500))).toBe(0);
      expect(getLessonPercent(item, progress(item.id, 0, true))).toBe(100);
      expect(isLessonComplete(item, progress(item.id, 500), 90)).toBe(false);
      expect(isLessonComplete(item, progress(item.id, 0, true), 90)).toBe(true);
      expect(isLessonComplete(item, undefined, 0)).toBe(false);
    }
  });

  test("video percent is unchanged: watch time over duration", () => {
    expect(getLessonPercent(lesson("v"), progress("v", 45))).toBe(45);
    expect(isLessonComplete(lesson("v"), progress("v", 90), 90)).toBe(true);
  });

  test("course percent and completion mix the types", () => {
    const c = typedCourse([lesson("v"), reading, quiz], { requireAttestation: false });
    const map = new Map([
      ["v", progress("v", 100)],
      ["r", progress("r", 0, true)],
    ]);
    expect(computeCoursePercent(c, map)).toBe(67);
    const evaluation = evaluateCourseCompletion(c, map, courseProgress());
    expect(evaluation.ready).toBe(false);
    expect(evaluation.reasons).toEqual(['Quiz "Lesson q" hasn\'t been passed.']);
    map.set("q", progress("q", 0, true));
    expect(computeCoursePercent(c, map)).toBe(100);
    expect(evaluateCourseCompletion(c, map, courseProgress()).ready).toBe(true);
  });

  test("an unread reading explains itself", () => {
    const c = typedCourse([reading], { requireAttestation: false });
    expect(evaluateCourseCompletion(c, new Map(), courseProgress()).reasons).toEqual([
      'Lesson "Lesson r" hasn\'t been marked as read.',
    ]);
  });

  test("an unpassed quiz locks what follows; a passed one opens it", () => {
    const c = typedCourse([quiz, lesson("after", { sortOrder: 1 })], { enforceSequence: true });
    expect([...getLockedLessonIds(c, new Map())]).toEqual(["after"]);
    // A failed attempt (a row, not completed) still locks it.
    expect([...getLockedLessonIds(c, new Map([["q", progress("q", 0)]]))]).toEqual(["after"]);
    expect(getLockedLessonIds(c, new Map([["q", progress("q", 0, true)]])).size).toBe(0);
  });

  test("outline labels per type", () => {
    const passed = { ...progress("q", 0, true), percentComplete: 85 };
    const failed = { ...progress("q", 0), percentComplete: 60 };
    expect(lessonStatusLabel(quiz, passed, 90)).toBe("Passed 85%");
    expect(lessonStatusLabel(quiz, failed, 90)).toBe("Best 60%, not passed yet");
    expect(lessonStatusLabel(quiz, undefined, 90)).toBe("Not started");
    expect(lessonStatusLabel(reading, progress("r", 0, true), 90)).toBe("Read");
    expect(lessonStatusLabel(reading, undefined, 90)).toBe("Not started");
    expect(lessonStatusLabel(lesson("v"), progress("v", 40), 90)).toBe("40% watched");
    expect(lessonStatusLabel(lesson("v"), progress("v", 95), 90)).toBe("Completed");
    expect(lessonStatusLabel(lesson("v"), undefined, 90)).toBe("Not started");
    expect(lessonLengthLabel(quiz)).toBe("pass mark 80%");
    expect(lessonLengthLabel(lesson("v", { durationSeconds: 270 }))).toBe("4m 30s");
    expect(lessonLengthLabel(reading)).toBe("1 min read");
  });
});

describe("reading time", () => {
  test("counts words, not Markdown syntax", () => {
    expect(countWords("")).toBe(0);
    expect(countWords(null)).toBe(0);
    expect(countWords("# Title\n\n- one **two** [three](https://example.com)\n> four")).toBe(5);
    expect(countWords("```\ncode block words\n```\nafter")).toBe(1);
  });

  test("words at 200 a minute, rounded up to whole minutes", () => {
    expect(readingTimeSeconds("")).toBe(0);
    expect(readingTimeSeconds("word")).toBe(60);
    expect(readingTimeSeconds(Array(200).fill("word").join(" "))).toBe(60);
    expect(readingTimeSeconds(Array(201).fill("word").join(" "))).toBe(120);
    expect(readingTimeSeconds(Array(1000).fill("word").join(" "))).toBe(300);
  });

  test("the course estimate adds reading time and a fixed time per quiz", () => {
    const c = typedCourse([
      lesson("v", { durationSeconds: 90 }),
      lesson("r", { type: "READING", body: Array(400).fill("w").join(" "), durationSeconds: 999 }),
      lesson("q", { type: "QUIZ", durationSeconds: 999 }),
    ]);
    expect(getCourseDurationSeconds(c)).toBe(90 + 120 + QUIZ_ESTIMATE_SECONDS);
  });
});

describe("withoutReadingText", () => {
  test("drops reading text but keeps its reading time", () => {
    const body = `# Heading\n\n${"Officers lead by example. ".repeat(100)}`;
    const original = course();
    original.modules[0].lessons[0] = lesson("r", { type: "READING", body });
    const stripped = withoutReadingText(original);
    const strippedBody = stripped.modules[0].lessons[0].body ?? "";
    expect(strippedBody).not.toContain("Officers");
    expect(readingTimeSeconds(strippedBody)).toBe(readingTimeSeconds(body));
    expect(original.modules[0].lessons[0].body).toBe(body);
    expect(stripped.modules[1].lessons[0]).toBe(original.modules[1].lessons[0]);
  });
});

describe("what's left", () => {
  const video = lesson("v", { title: "Planning a successful term" });
  const reading = lesson("r", { type: "READING", title: "Read me", body: "Words.", sortOrder: 1 });
  const quiz = lesson("q", { type: "QUIZ", title: "Check", durationSeconds: 0, sortOrder: 2 });
  const optional = lesson("o", { title: "Extra", required: false, sortOrder: 3 });
  const all = typedCourse([video, reading, quiz, optional], { minWatchPercent: 80 });
  const texts = (items: { text: string }[]) => items.map((item) => item.text);

  test("names each required lesson, the watch time and the attestation in the learner's words", () => {
    const map = new Map([
      ["v", progress("v", 60)],
      ["q", { ...progress("q", 0), percentComplete: 50 }],
    ]);
    const items = getOutstandingRequirements(
      { ...all, minTotalPlayedSeconds: 600 },
      map,
      courseProgress({ totalPlayedSeconds: 125 }),
    );
    expect(texts(items)).toEqual([
      'Watch "Planning a successful term" (60% watched, need 80%)',
      'Mark "Read me" as read',
      'Pass the quiz "Check" (best 50%, need 80%)',
      "Watch at least 10 minutes of video in total (2 minutes so far)",
      "Confirm the attestation, once everything above is done",
    ]);
    const first = items[0];
    expect(first.kind === "lesson" && first.lesson.id).toBe("v");
  });

  test("an unwatched video and an untried quiz just say what to do", () => {
    expect(texts(getOutstandingRequirements(all, new Map(), null))).toEqual([
      'Watch "Planning a successful term"',
      'Mark "Read me" as read',
      'Pass the quiz "Check" (pass mark 80%)',
      "Confirm the attestation, once everything above is done",
    ]);
  });

  test("only the attestation left; nothing once it's given or the course is completed", () => {
    const done = new Map([
      ["v", progress("v", 100)],
      ["r", progress("r", 0, true)],
      ["q", progress("q", 0, true)],
    ]);
    expect(texts(getOutstandingRequirements(all, done, courseProgress()))).toEqual([
      "Confirm the attestation",
    ]);
    expect(
      getOutstandingRequirements(all, done, { ...courseProgress(), attestation: { id: "a" } }),
    ).toEqual([]);
    expect(
      getOutstandingRequirements(all, new Map(), courseProgress({ completedAt: now })),
    ).toEqual([]);
  });

  test("marks lessons the sequence keeps closed", () => {
    const items = getOutstandingRequirements({ ...all, enforceSequence: true }, new Map(), null);
    expect(items.map((item) => item.kind === "lesson" && item.locked)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  test("the dashboard line: where to start, then the next step and how many more", () => {
    expect(courseNextStepText(all, new Map(), null)).toBe(
      'Start with "Planning a successful term"',
    );
    const map = new Map([["v", progress("v", 60)]]);
    expect(courseNextStepText(all, map, courseProgress())).toBe(
      'Next: Watch "Planning a successful term" (60% watched, need 80%) · 3 more to do',
    );
    const done = new Map([
      ["v", progress("v", 100)],
      ["r", progress("r", 0, true)],
      ["q", progress("q", 0, true)],
    ]);
    expect(courseNextStepText(all, done, courseProgress())).toBe("Next: Confirm the attestation");
    expect(courseNextStepText(all, done, courseProgress({ completedAt: now }))).toBe("");
  });
});

describe("estimatedDurationSource", () => {
  const lesson = (
    type: "VIDEO" | "READING" | "QUIZ",
    durationSeconds = 0,
    body: string | null = null,
  ) => ({
    type,
    durationSeconds,
    body,
  });

  test("the lessons' lengths when any lesson has one", () => {
    expect(
      estimatedDurationSource({
        estimatedMinutes: 20,
        modules: [{ lessons: [lesson("VIDEO", 240)] }],
      }),
    ).toBe("lessons");
    // A quiz always has an estimate.
    expect(
      estimatedDurationSource({ estimatedMinutes: 20, modules: [{ lessons: [lesson("QUIZ")] }] }),
    ).toBe("lessons");
  });

  test("the course's estimate while no lesson has a length", () => {
    expect(
      estimatedDurationSource({ estimatedMinutes: 20, modules: [{ lessons: [lesson("VIDEO")] }] }),
    ).toBe("course");
    expect(estimatedDurationSource({ estimatedMinutes: 0, modules: [] })).toBe("none");
  });
});
