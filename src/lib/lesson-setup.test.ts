import { describe, expect, test } from "bun:test";

import { type LessonSetup, lessonSetupProblem } from "./lesson-setup";

const base: LessonSetup = {
  type: "VIDEO",
  mediaType: "VIMEO",
  vimeoId: "123",
  youtubeId: null,
  videoUrl: null,
  durationSeconds: 60,
  body: null,
  questions: [],
};

describe("lessonSetupProblem", () => {
  test("video: needs the video and a duration", () => {
    expect(lessonSetupProblem(base)).toBeNull();
    expect(lessonSetupProblem({ ...base, vimeoId: null })).toContain("Add the video");
    expect(lessonSetupProblem({ ...base, durationSeconds: 0 })).toContain("Set the duration");
  });

  test("reading: needs text, not a video", () => {
    const reading = { ...base, type: "READING" as const, vimeoId: null, durationSeconds: 0 };
    expect(lessonSetupProblem(reading)).toContain("Write the reading");
    expect(lessonSetupProblem({ ...reading, body: "Hello" })).toBeNull();
  });

  test("quiz: needs valid questions", () => {
    const quiz = { ...base, type: "QUIZ" as const, vimeoId: null, durationSeconds: 0 };
    expect(lessonSetupProblem(quiz)).toContain("at least one question");
    expect(
      lessonSetupProblem({
        ...quiz,
        questions: [
          {
            prompt: "Q",
            allowMultiple: false,
            options: [
              { text: "a", correct: true },
              { text: "b", correct: false },
            ],
          },
        ],
      }),
    ).toBeNull();
  });
});
