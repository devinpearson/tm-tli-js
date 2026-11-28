import { describe, expect, test } from "bun:test";

import {
  copyTitle,
  countContent,
  courseDuplicateSummary,
  moduleCopySummary,
  planCourseCopy,
  planModuleCopy,
  type SourceCourse,
  type SourceModule,
  uniqueSlug,
} from "@/lib/course-copy";

const at = new Date("2026-01-01T00:00:00Z");

function sourceModule(overrides: Partial<SourceModule> = {}): SourceModule {
  return {
    id: "m1",
    courseId: "c1",
    title: "Welcome",
    description: "Intro",
    resourceUrl: "/uploads/checklist.pdf",
    resourceLabel: "Checklist",
    sortOrder: 3,
    createdAt: at,
    updatedAt: at,
    lessons: [
      {
        id: "l1",
        moduleId: "m1",
        title: "Video",
        type: "VIDEO",
        captionsUrl: "/uploads/captions.vtt",
        transcript: "Hello",
        body: null,
        passPercent: 80,
        maxAttempts: null,
        mediaType: "VIMEO",
        vimeoId: "12345",
        youtubeId: null,
        videoUrl: null,
        durationSeconds: 120,
        sortOrder: 0,
        required: true,
        resourceUrl: null,
        resourceLabel: null,
        createdAt: at,
        updatedAt: at,
        questions: [],
      },
      {
        id: "l2",
        moduleId: "m1",
        title: "Quiz",
        type: "QUIZ",
        captionsUrl: null,
        transcript: null,
        body: "Answer these",
        passPercent: 70,
        maxAttempts: 3,
        mediaType: "VIMEO",
        vimeoId: null,
        youtubeId: null,
        videoUrl: null,
        durationSeconds: 0,
        sortOrder: 1,
        required: false,
        resourceUrl: null,
        resourceLabel: null,
        createdAt: at,
        updatedAt: at,
        questions: [
          {
            id: "q1",
            lessonId: "l2",
            prompt: "How often?",
            explanation: "Every week",
            allowMultiple: false,
            sortOrder: 0,
            createdAt: at,
            updatedAt: at,
            options: [
              { id: "o1", questionId: "q1", text: "Never", correct: false, sortOrder: 0 },
              { id: "o2", questionId: "q1", text: "Weekly", correct: true, sortOrder: 1 },
            ],
          },
        ],
      },
    ],
    ...overrides,
  };
}

function sourceCourse(): SourceCourse {
  return {
    id: "c1",
    title: "Club Officer Essentials",
    slug: "club-officer-essentials",
    announcedAt: null,
    announcedByName: null,
    objectives: "Lead well",
    estimatedMinutes: 45,
    published: true,
    minWatchPercent: 85,
    minTotalPlayedSeconds: 600,
    requireAttestation: false,
    enforceSequence: true,
    officerTraining: true,
    targetRoles: ["Club President"],
    publishAt: new Date("2026-02-01T00:00:00Z"),
    unpublishAt: new Date("2026-03-01T00:00:00Z"),
    copiedFromId: "older",
    createdAt: at,
    updatedAt: at,
    modules: [sourceModule({ id: "m2", sortOrder: 5, title: "Second" }), sourceModule()],
  };
}

describe("copyTitle and uniqueSlug", () => {
  test("suggests a copy title", () => {
    expect(copyTitle("  Essentials ")).toBe("Essentials (copy)");
  });

  test("uses the title's slug when free, else numbers it", () => {
    expect(uniqueSlug("Essentials (copy)", [])).toBe("essentials-copy");
    expect(uniqueSlug("Essentials (copy)", ["essentials-copy"])).toBe("essentials-copy-2");
    expect(uniqueSlug("Essentials (copy)", ["essentials-copy", "essentials-copy-2"])).toBe(
      "essentials-copy-3",
    );
    expect(uniqueSlug("!!!", [])).toBe("course");
  });
});

describe("planModuleCopy", () => {
  test("copies every lesson field and quiz without ids, foreign keys or timestamps", () => {
    const plan = planModuleCopy(sourceModule(), 7);
    expect(plan).not.toHaveProperty("id");
    expect(plan).not.toHaveProperty("courseId");
    expect(plan).not.toHaveProperty("createdAt");
    expect(plan.sortOrder).toBe(7);
    expect(plan.resourceUrl).toBe("/uploads/checklist.pdf");

    const lessons = plan.lessons?.create as Record<string, unknown>[];
    expect(lessons).toHaveLength(2);
    expect(lessons[0]).toMatchObject({
      title: "Video",
      type: "VIDEO",
      vimeoId: "12345",
      captionsUrl: "/uploads/captions.vtt",
      transcript: "Hello",
      durationSeconds: 120,
    });
    expect(lessons[0]).not.toHaveProperty("id");
    expect(lessons[0]).not.toHaveProperty("moduleId");
    expect(lessons[1]).toMatchObject({ body: "Answer these", maxAttempts: 3, required: false });

    const questions = (lessons[1].questions as { create: Record<string, unknown>[] }).create;
    expect(questions[0]).toMatchObject({ prompt: "How often?", explanation: "Every week" });
    expect(questions[0]).not.toHaveProperty("lessonId");
    const options = (questions[0].options as { create: Record<string, unknown>[] }).create;
    expect(options).toEqual([
      { text: "Never", correct: false, sortOrder: 0 },
      { text: "Weekly", correct: true, sortOrder: 1 },
    ]);
  });
});

describe("planCourseCopy", () => {
  test("keeps the settings, starts unpublished without a schedule and points back", () => {
    const plan = planCourseCopy(sourceCourse(), { title: "Essentials 2027", slug: "e-2027" });
    // A duplicate isn't announced (backlog 9.6).
    expect(plan).not.toHaveProperty("announcedAt");
    expect(plan).toMatchObject({
      title: "Essentials 2027",
      slug: "e-2027",
      objectives: "Lead well",
      estimatedMinutes: 45,
      minWatchPercent: 85,
      minTotalPlayedSeconds: 600,
      requireAttestation: false,
      enforceSequence: true,
      officerTraining: true,
      targetRoles: ["Club President"],
      published: false,
      publishAt: null,
      unpublishAt: null,
      copiedFromId: "c1",
    });
    expect(plan).not.toHaveProperty("id");
  });

  test("renumbers modules in their order", () => {
    const plan = planCourseCopy(sourceCourse(), { title: "T", slug: "t" });
    const modules = plan.modules?.create as { title: string; sortOrder: number }[];
    expect(modules.map((module) => [module.title, module.sortOrder])).toEqual([
      ["Welcome", 0],
      ["Second", 1],
    ]);
  });
});

describe("summaries", () => {
  test("count and describe the copy", () => {
    const counts = countContent(sourceCourse().modules);
    expect(counts).toEqual({ modules: 2, lessons: 4, questions: 2 });
    expect(
      courseDuplicateSummary({ sourceTitle: "A", title: "A (copy)", slug: "a-copy", counts }),
    ).toBe(
      'Duplicated "A" as "A (copy)" (/courses/a-copy, unpublished; 2 modules, 4 lessons, 2 quiz questions).',
    );
    expect(
      moduleCopySummary({
        moduleTitle: "Welcome",
        sourceCourseTitle: "A",
        targetCourseTitle: "B",
        counts: countContent([sourceModule()]),
      }),
    ).toBe('Copied module "Welcome" from "A" into "B" (2 lessons, 1 quiz question).');
  });
});
