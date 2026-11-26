import { describe, expect, test } from "bun:test";
import { PUT as orderQuestions } from "@/app/api/admin/lessons/[lessonId]/questions/order/route";
import { POST as addQuestion } from "@/app/api/admin/lessons/[lessonId]/questions/route";
import { PATCH as patchLesson } from "@/app/api/admin/lessons/[lessonId]/route";
import { POST as createLesson } from "@/app/api/admin/modules/[moduleId]/lessons/route";
import {
  DELETE as deleteQuestion,
  PUT as saveQuestion,
} from "@/app/api/admin/questions/[questionId]/route";
import { POST as submitQuiz } from "@/app/api/lessons/[lessonId]/quiz/route";
import { POST as markRead } from "@/app/api/lessons/[lessonId]/read/route";
import { POST as sendProgress } from "@/app/api/progress/route";
import { type CourseWithContent, computeCoursePercent } from "@/lib/courses";
import { getQuizStateFor } from "@/lib/lesson-activity";
import { getReportRows } from "@/lib/queries";

import {
  createAdmin,
  createCourse,
  createUser,
  jsonRequest,
  prisma,
  request,
  routeParams,
  settle,
  signIn,
  testState,
  watchLessons,
} from "./helpers";

async function read(lessonId: string) {
  const response = await markRead(
    request(`/api/lessons/${lessonId}/read`, { method: "POST" }),
    routeParams({ lessonId }),
  );
  return { status: response.status, body: await response.json() };
}

async function submit(lessonId: string, answers: Record<string, string[]>) {
  const response = await submitQuiz(
    jsonRequest(`/api/lessons/${lessonId}/quiz`, { answers }),
    routeParams({ lessonId }),
  );
  return { status: response.status, body: await response.json() };
}

/** A quiz lesson's two questions: q1 single answer (B), q2 multiple (A and C). */
async function addQuestions(lessonId: string) {
  const q1 = await prisma.quizQuestion.create({
    data: {
      lessonId,
      prompt: "Who chairs the Exco meeting?",
      explanation: "The President chairs it.",
      sortOrder: 0,
      options: {
        create: [
          { text: "Treasurer", correct: false, sortOrder: 0 },
          { text: "President", correct: true, sortOrder: 1 },
        ],
      },
    },
    include: { options: { orderBy: { sortOrder: "asc" } } },
  });
  const q2 = await prisma.quizQuestion.create({
    data: {
      lessonId,
      prompt: "Which are membership programmes?",
      allowMultiple: true,
      sortOrder: 1,
      options: {
        create: [
          { text: "Talk Up Toastmasters!", correct: true, sortOrder: 0 },
          { text: "Pathways", correct: false, sortOrder: 1 },
          { text: "Beat the Clock", correct: true, sortOrder: 2 },
        ],
      },
    },
    include: { options: { orderBy: { sortOrder: "asc" } } },
  });
  const right = {
    [q1.id]: [q1.options[1].id],
    [q2.id]: [q2.options[0].id, q2.options[2].id],
  };
  const half = { [q1.id]: [q1.options[1].id], [q2.id]: [q2.options[0].id] };
  const wrong = { [q1.id]: [q1.options[0].id], [q2.id]: [q2.options[1].id] };
  return { q1, q2, right, half, wrong };
}

async function quizCourse(
  options: Parameters<typeof createCourse>[0] & { maxAttempts?: number | null } = {},
) {
  const { maxAttempts = null, ...rest } = options;
  const course = await createCourse({
    lessons: [{ type: "QUIZ", passPercent: 80, maxAttempts, videoUrl: null, durationSeconds: 0 }],
    ...rest,
  });
  const quiz = course.lessons[0];
  return { course, quiz, ...(await addQuestions(quiz.id)) };
}

async function courseWithContent(courseId: string): Promise<CourseWithContent> {
  return prisma.course.findUniqueOrThrow({
    where: { id: courseId },
    include: { modules: { include: { lessons: true } } },
  });
}

describe("POST /api/lessons/[id]/read", () => {
  test("needs a session", async () => {
    const course = await createCourse({ lessons: [{ type: "READING", body: "Text" }] });
    expect((await read(course.lessons[0].id)).status).toBe(401);
  });

  test("completes the reading lesson, and the course when it was the last requirement", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ lessons: [{ type: "READING", body: "Read me" }] });
    const lessonId = course.lessons[0].id;

    const first = await read(lessonId);
    expect(first).toMatchObject({ status: 200, body: { completed: true, courseCompleted: true } });
    // Again: no second completion.
    const second = await read(lessonId);
    expect(second.body.courseCompleted).toBe(false);
    await settle();

    expect(await prisma.lessonProgress.findFirstOrThrow()).toMatchObject({
      completed: true,
      percentComplete: 100,
    });
    expect(await prisma.courseCompletion.count()).toBe(1);
    expect(await prisma.courseProgress.findFirstOrThrow()).toMatchObject({
      status: "COMPLETED",
      lastLessonId: lessonId,
    });
  });

  test("404 for an unpublished course or a missing lesson; 400 for another type", async () => {
    const admin = await createAdmin();
    signIn(admin);
    const draft = await createCourse({
      published: false,
      lessons: [{ type: "READING", body: "Draft" }],
    });
    expect((await read(draft.lessons[0].id)).status).toBe(404);
    expect((await read("nope")).status).toBe(404);
    const video = await createCourse();
    expect((await read(video.lessons[0].id)).status).toBe(400);
    expect(await prisma.lessonProgress.count()).toBe(0);
  });

  test("403 while the sequence keeps it locked", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({
      enforceSequence: true,
      lessons: [{ durationSeconds: 100 }, { type: "READING", body: "Second" }],
    });
    expect((await read(course.lessons[1].id)).status).toBe(403);
    await watchLessons(user.id, [course.lessons[0]]);
    expect((await read(course.lessons[1].id)).status).toBe(200);
  });

  test("a watch report can't overwrite a reading lesson's progress", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ lessons: [{ type: "READING", body: "Text" }] });
    await read(course.lessons[0].id);
    const response = await sendProgress(
      jsonRequest("/api/progress", {
        lessonId: course.lessons[0].id,
        playedDelta: 1,
        currentPosition: 1,
      }),
    );
    expect(response.status).toBe(400);
    expect((await prisma.lessonProgress.findFirstOrThrow()).completed).toBe(true);
  });
});

describe("POST /api/lessons/[id]/quiz", () => {
  test("grades on the server: exact sets for multiple answers, score, pass mark", async () => {
    const user = await createUser();
    signIn(user);
    const { quiz, q1, q2, half, right } = await quizCourse({ requireAttestation: true });

    const failed = await submit(quiz.id, half);
    expect(failed.status).toBe(200);
    expect(failed.body).toMatchObject({
      scorePercent: 50,
      passed: false,
      correctCount: 1,
      questionCount: 2,
      attemptsUsed: 1,
      attemptsRemaining: null,
      lessonCompleted: false,
      reveal: false,
    });
    // Explanations are shown, but not which options were right while retries remain.
    expect(failed.body.results).toEqual([
      {
        questionId: q1.id,
        correct: true,
        chosenOptionIds: [q1.options[1].id],
        correctOptionIds: null,
        explanation: "The President chairs it.",
      },
      {
        questionId: q2.id,
        correct: false,
        chosenOptionIds: [q2.options[0].id],
        correctOptionIds: null,
        explanation: null,
      },
    ]);

    const passed = await submit(quiz.id, right);
    expect(passed.body).toMatchObject({
      scorePercent: 100,
      passed: true,
      reveal: true,
      lessonCompleted: true,
      // Attestation still required.
      courseCompleted: false,
      best: { scorePercent: 100, passed: true },
    });
    expect(passed.body.results[1].correctOptionIds).toEqual([q2.options[0].id, q2.options[2].id]);

    const attempts = await prisma.quizAttempt.findMany({ orderBy: { createdAt: "asc" } });
    expect(attempts.map((a) => [a.scorePercent, a.passed])).toEqual([
      [50, false],
      [100, true],
    ]);
    expect(attempts[0].answers).toEqual(half);
    expect(await prisma.lessonProgress.findFirstOrThrow()).toMatchObject({
      completed: true,
      percentComplete: 100,
    });
  });

  test("a pass stays passed when a later attempt fails; the best score is kept", async () => {
    const user = await createUser();
    signIn(user);
    const { quiz, right, wrong } = await quizCourse({ requireAttestation: true });
    await submit(quiz.id, right);
    const later = await submit(quiz.id, wrong);
    expect(later.body).toMatchObject({ passed: false, lessonCompleted: true, reveal: true });
    expect(await prisma.lessonProgress.findFirstOrThrow()).toMatchObject({
      completed: true,
      percentComplete: 100,
    });
  });

  test("answers for other questions and bogus option ids count for nothing", async () => {
    const user = await createUser();
    signIn(user);
    const { quiz, q1, q2 } = await quizCourse();
    const result = await submit(quiz.id, {
      [q1.id]: [q2.options[0].id],
      [q2.id]: ["made-up", q2.options[0].id, q2.options[0].id],
      other: ["x"],
    });
    expect(result.body.scorePercent).toBe(0);
    const stored = await prisma.quizAttempt.findFirstOrThrow();
    expect(stored.answers).toEqual({ [q2.id]: [q2.options[0].id] });
  });

  test("409 once every allowed attempt is used, and nothing more is stored", async () => {
    const user = await createUser();
    signIn(user);
    const { quiz, wrong, right } = await quizCourse({ maxAttempts: 2 });
    expect((await submit(quiz.id, wrong)).body.attemptsRemaining).toBe(1);
    const last = await submit(quiz.id, wrong);
    expect(last.body).toMatchObject({ attemptsRemaining: 0, reveal: true });
    const refused = await submit(quiz.id, right);
    expect(refused.status).toBe(409);
    expect(await prisma.quizAttempt.count()).toBe(2);
  });

  test("simultaneous submits can't exceed the attempt limit", async () => {
    const user = await createUser();
    signIn(user);
    const { quiz, wrong } = await quizCourse({ maxAttempts: 1 });
    const results = await Promise.all([submit(quiz.id, wrong), submit(quiz.id, wrong)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.quizAttempt.count()).toBe(1);
  });

  test("403 while locked, 404 for a learner on an unpublished course, 400 for a non-quiz", async () => {
    const user = await createUser();
    signIn(user);
    const locked = await createCourse({
      enforceSequence: true,
      lessons: [{ durationSeconds: 100 }, { type: "QUIZ" }],
    });
    const { right } = await addQuestions(locked.lessons[1].id);
    expect((await submit(locked.lessons[1].id, right)).status).toBe(403);

    const draft = await quizCourse({ published: false });
    expect((await submit(draft.quiz.id, draft.right)).status).toBe(404);

    const video = await createCourse();
    expect((await submit(video.lessons[0].id, {})).status).toBe(400);
    expect(await prisma.quizAttempt.count()).toBe(0);
    expect(await prisma.lessonProgress.count()).toBe(0);
  });

  test("an admin previewing a draft gets the grade, and nothing is recorded", async () => {
    const admin = await createAdmin();
    signIn(admin);
    const { quiz, right } = await quizCourse({ published: false });
    const result = await submit(quiz.id, right);
    expect(result).toMatchObject({ status: 200, body: { preview: true, passed: true } });
    expect(await prisma.quizAttempt.count()).toBe(0);
    expect(await prisma.lessonProgress.count()).toBe(0);
    expect(await prisma.courseProgress.count()).toBe(0);
  });

  test("a quiz with no questions can't be submitted", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ lessons: [{ type: "QUIZ" }] });
    expect((await submit(course.lessons[0].id, {})).status).toBe(400);
  });

  test("passing the final quiz completes the course exactly once", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({
      lessons: [{ durationSeconds: 100 }, { type: "READING", body: "Text" }, { type: "QUIZ" }],
    });
    const { right } = await addQuestions(course.lessons[2].id);
    await watchLessons(user.id, [course.lessons[0]]);
    await read(course.lessons[1].id);
    expect(await prisma.courseCompletion.count()).toBe(0);

    const [a, b] = await Promise.all([
      submit(course.lessons[2].id, right),
      submit(course.lessons[2].id, right),
    ]);
    expect([a.body.courseCompleted, b.body.courseCompleted].filter(Boolean)).toHaveLength(1);
    await settle();
    expect(await prisma.courseCompletion.count()).toBe(1);
    expect(testState.sentEmails).toHaveLength(1);
    expect((await prisma.courseProgress.findFirstOrThrow()).status).toBe("COMPLETED");
  });
});

describe("what the learner's page gets before submitting", () => {
  test("no correct flags and no explanations", async () => {
    const user = await createUser();
    const { quiz } = await quizCourse();
    const state = await getQuizStateFor(quiz, user.id);
    const json = JSON.stringify(state.questions);
    expect(state.questions).toHaveLength(2);
    expect(json).not.toContain("correct");
    expect(json).not.toContain("President chairs");
    expect(state).toMatchObject({ attemptsUsed: 0, best: null, lastResult: null });
  });

  test("on a return visit: the best result and the latest attempt's feedback", async () => {
    const user = await createUser();
    signIn(user);
    const { quiz, half, wrong } = await quizCourse();
    await submit(quiz.id, half);
    await submit(quiz.id, wrong);
    const state = await getQuizStateFor(quiz, user.id);
    expect(state).toMatchObject({
      attemptsUsed: 2,
      best: { scorePercent: 50, passed: false },
      lastResult: { scorePercent: 0, passed: false, reveal: false },
    });
    expect(state.lastResult?.results.every((r) => r.correctOptionIds === null)).toBe(true);
  });
});

describe("the report percent with reading and quiz lessons", () => {
  test("SQL matches computeCoursePercent", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({
      requireAttestation: true,
      lessons: [{ durationSeconds: 100 }, { type: "READING", body: "Text" }, { type: "QUIZ" }],
    });
    const { wrong } = await addQuestions(course.lessons[2].id);
    await prisma.lessonProgress.create({
      data: { userId: user.id, lessonId: course.lessons[0].id, playedSeconds: 37 },
    });
    await read(course.lessons[1].id);
    await submit(course.lessons[2].id, wrong);

    const [row] = await getReportRows({ courseId: course.id }, { limit: 10 });
    const progress = await prisma.lessonProgress.findMany({ where: { userId: user.id } });
    const expected = computeCoursePercent(
      await courseWithContent(course.id),
      new Map(progress.map((p) => [p.lessonId, p])),
    );
    expect(expected).toBe(Math.round((37 + 100 + 0) / 3));
    expect(row.percent).toBe(expected);
  });
});

describe("admin quiz APIs", () => {
  async function adminQuiz() {
    const admin = await createAdmin();
    signIn(admin);
    const course = await createCourse({ lessons: [{ type: "QUIZ" }] });
    return { admin, course, lessonId: course.lessons[0].id };
  }

  async function add(lessonId: string, body?: unknown) {
    const response = await addQuestion(
      body === undefined
        ? request(`/api/admin/lessons/${lessonId}/questions`, { method: "POST" })
        : jsonRequest(`/api/admin/lessons/${lessonId}/questions`, body),
      routeParams({ lessonId }),
    );
    return { status: response.status, body: await response.json() };
  }

  async function save(questionId: string, body: unknown) {
    const response = await saveQuestion(
      jsonRequest(`/api/admin/questions/${questionId}`, body, "PUT"),
      routeParams({ questionId }),
    );
    return { status: response.status, body: await response.json() };
  }

  test("need an admin", async () => {
    const { lessonId } = await adminQuiz();
    signIn(await createUser());
    expect((await add(lessonId)).status).toBe(403);
    expect((await save("x", {})).status).toBe(403);
  });

  test("add a placeholder question, then save it whole, keeping option ids", async () => {
    const { lessonId } = await adminQuiz();
    const added = await add(lessonId);
    expect(added.status).toBe(201);
    expect(added.body.options).toHaveLength(2);
    const [first, second] = added.body.options;

    const saved = await save(added.body.id, {
      prompt: "Pick the right ones",
      explanation: "  Because.  ",
      allowMultiple: true,
      options: [
        { id: second.id, text: "Second, now first", correct: true },
        { text: "New", correct: true },
        { id: "someone-elses-option", text: "Treated as new", correct: false },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ prompt: "Pick the right ones", explanation: "Because." });
    expect(saved.body.options.map((o: { text: string }) => o.text)).toEqual([
      "Second, now first",
      "New",
      "Treated as new",
    ]);
    expect(saved.body.options[0].id).toBe(second.id);
    expect(await prisma.quizOption.findUnique({ where: { id: first.id } })).toBeNull();
  });

  test("refuses invalid questions", async () => {
    const { lessonId } = await adminQuiz();
    const { body } = await add(lessonId);
    const valid = {
      prompt: "Q",
      allowMultiple: false,
      options: [
        { text: "a", correct: true },
        { text: "b", correct: false },
      ],
    };
    expect((await save(body.id, { ...valid, prompt: "" })).status).toBe(400);
    expect((await save(body.id, { ...valid, options: valid.options.slice(0, 1) })).status).toBe(
      400,
    );
    const noneCorrect = valid.options.map((o) => ({ ...o, correct: false }));
    expect((await save(body.id, { ...valid, options: noneCorrect })).status).toBe(400);
    const twoCorrect = valid.options.map((o) => ({ ...o, correct: true }));
    const single = await save(body.id, { ...valid, options: twoCorrect });
    expect(single.status).toBe(400);
    expect(single.body.error).toContain("exactly one correct");
    expect(
      (await save(body.id, { ...valid, allowMultiple: true, options: twoCorrect })).status,
    ).toBe(200);
    expect((await add(lessonId, { ...valid, prompt: " " })).status).toBe(400);
    expect((await save("missing", valid)).status).toBe(404);
  });

  test("questions only go on quiz lessons", async () => {
    const admin = await createAdmin();
    signIn(admin);
    const video = await createCourse();
    expect((await add(video.lessons[0].id)).status).toBe(400);
    expect((await add("missing")).status).toBe(404);
  });

  test("reorder needs every question once; delete removes options; lessons cascade", async () => {
    const { lessonId } = await adminQuiz();
    const a = (await add(lessonId)).body;
    const b = (await add(lessonId)).body;
    const order = (ids: string[]) =>
      orderQuestions(
        jsonRequest(`/api/admin/lessons/${lessonId}/questions/order`, { ids }, "PUT"),
        routeParams({ lessonId }),
      );
    expect((await order([a.id])).status).toBe(409);
    expect((await order([b.id, a.id])).status).toBe(200);
    const ordered = await prisma.quizQuestion.findMany({ orderBy: { sortOrder: "asc" } });
    expect(ordered.map((q) => q.id)).toEqual([b.id, a.id]);

    await deleteQuestion(
      request(`/api/admin/questions/${a.id}`, { method: "DELETE" }),
      routeParams({ questionId: a.id }),
    );
    expect(await prisma.quizOption.count({ where: { questionId: a.id } })).toBe(0);

    await prisma.lesson.delete({ where: { id: lessonId } });
    expect(await prisma.quizQuestion.count()).toBe(0);
    expect(await prisma.quizOption.count()).toBe(0);
  });

  test("creates reading and quiz lessons without video fields", async () => {
    const admin = await createAdmin();
    signIn(admin);
    const course = await createCourse({ lessons: [] });
    const module = await prisma.module.findFirstOrThrow({ where: { courseId: course.id } });
    const create = async (body: unknown) => {
      const response = await createLesson(
        jsonRequest(`/api/admin/modules/${module.id}/lessons`, body),
        routeParams({ moduleId: module.id }),
      );
      return { status: response.status, body: await response.json() };
    };
    const reading = await create({ title: "Read", type: "READING", body: "# Hi" });
    expect(reading).toMatchObject({ status: 201, body: { type: "READING", body: "# Hi" } });
    const quiz = await create({ title: "Check", type: "QUIZ", passPercent: 70, maxAttempts: 3 });
    expect(quiz.body).toMatchObject({ type: "QUIZ", passPercent: 70, maxAttempts: 3 });
    expect((await create({ title: "Check", type: "QUIZ", passPercent: 0 })).status).toBe(400);
    // A video still needs its video.
    expect((await create({ title: "Vid", mediaType: "VIMEO" })).status).toBe(400);
  });

  test("changes a lesson's type only while nobody has progress on it", async () => {
    const admin = await createAdmin();
    signIn(admin);
    const course = await createCourse({ lessons: [{ type: "READING", body: "x" }] });
    const lessonId = course.lessons[0].id;
    const patch = (body: unknown) =>
      patchLesson(
        jsonRequest(`/api/admin/lessons/${lessonId}`, body, "PATCH"),
        routeParams({ lessonId }),
      );
    expect((await patch({ type: "QUIZ" })).status).toBe(200);
    expect((await patch({ passPercent: 101 })).status).toBe(400);
    expect((await patch({ passPercent: 90, maxAttempts: null })).status).toBe(200);

    const learner = await createUser();
    await prisma.lessonProgress.create({ data: { userId: learner.id, lessonId } });
    const refused = await patch({ type: "VIDEO" });
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toContain("can't change");
    // Same type again is fine.
    expect((await patch({ type: "QUIZ", title: "Renamed" })).status).toBe(200);
    expect(await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } })).toMatchObject({
      type: "QUIZ",
      title: "Renamed",
      passPercent: 90,
    });
  });
});
