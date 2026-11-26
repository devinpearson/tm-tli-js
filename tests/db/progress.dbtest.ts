import { describe, expect, test } from "bun:test";

import { POST } from "@/app/api/progress/route";
import { completeCourse } from "@/lib/completions";
import { FIRST_REQUEST_CREDIT_SECONDS } from "@/lib/watch-credit";

import {
  createCourse,
  createUser,
  jsonRequest,
  prisma,
  settle,
  signIn,
  testState,
  watchLessons,
} from "./helpers";

async function sendProgress(lessonId: string, playedDelta: number, currentPosition = playedDelta) {
  const response = await POST(
    jsonRequest("/api/progress", { lessonId, playedDelta, currentPosition }),
  );
  return { status: response.status, body: await response.json() };
}

describe("POST /api/progress", () => {
  test("needs a session", async () => {
    const course = await createCourse();
    const result = await sendProgress(course.lessons[0].id, 1);
    expect(result.status).toBe(401);
  });

  test("answers 404 for an unpublished course, as for a missing lesson", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ published: false });

    expect((await sendProgress(course.lessons[0].id, 1)).status).toBe(404);
    expect((await sendProgress("no-such-lesson", 1)).status).toBe(404);
    expect(await prisma.lessonProgress.count()).toBe(0);
  });

  test("rejects a playedDelta above the per-request maximum", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse();
    expect((await sendProgress(course.lessons[0].id, 31)).status).toBe(400);
  });

  test("credits the first request a one-off allowance, then no more than the server's clock", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ lessons: [{ durationSeconds: 600 }] });
    const lessonId = course.lessons[0].id;

    const first = await sendProgress(lessonId, 30);
    expect(first.status).toBe(200);
    expect(first.body.creditedSeconds).toBe(FIRST_REQUEST_CREDIT_SECONDS);
    expect(first.body.lessonProgress.playedSeconds).toBe(FIRST_REQUEST_CREDIT_SECONDS);

    // Straight away again: no wall-clock time has passed, so nothing more is credited.
    const immediate = await sendProgress(lessonId, 30);
    expect(immediate.body.creditedSeconds).toBe(0);
    expect(immediate.body.carryOverSeconds).toBe(30);

    // Ten seconds later (the stored credit clock wound back), ten seconds are credited.
    const row = await prisma.lessonProgress.findFirstOrThrow({ where: { userId: user.id } });
    await prisma.lessonProgress.update({
      where: { id: row.id },
      data: { updatedAt: new Date(row.updatedAt.getTime() - 10_000) },
    });
    const later = await sendProgress(lessonId, 30);
    expect(later.body.creditedSeconds).toBeGreaterThanOrEqual(10);
    expect(later.body.creditedSeconds).toBeLessThanOrEqual(11);

    const stored = await prisma.lessonProgress.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.playedSeconds).toBe(FIRST_REQUEST_CREDIT_SECONDS + later.body.creditedSeconds);
    expect(stored.completed).toBe(false);
    const courseProgress = await prisma.courseProgress.findFirstOrThrow();
    expect(courseProgress).toMatchObject({
      status: "IN_PROGRESS",
      lastLessonId: lessonId,
      totalPlayedSeconds: stored.playedSeconds,
    });
  });

  test("locks a later lesson until the earlier required ones are done", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ enforceSequence: true, lessons: [{}, {}] });
    const [first, second] = course.lessons;

    const locked = await sendProgress(second.id, 1);
    expect(locked.status).toBe(403);
    expect(locked.body.error).toBe("Finish the earlier lessons to unlock this one.");
    expect(await prisma.lessonProgress.count({ where: { lessonId: second.id } })).toBe(0);

    await watchLessons(user.id, [first]);
    expect((await sendProgress(second.id, 1)).status).toBe(200);
  });

  test("completes the course once, with one completion record and one email", async () => {
    const user = await createUser({ name: "Ada Learner", clubNumber: "9682", district: "74" });
    signIn(user);
    const course = await createCourse({ title: "Club Officer Basics" });
    const lessonId = course.lessons[0].id;

    const result = await sendProgress(lessonId, 4);
    expect(result.status).toBe(200);
    expect(result.body.lessonProgress.completed).toBe(true);
    expect(result.body.courseProgress.status).toBe("COMPLETED");
    expect(result.body.courseProgress.completedAt).not.toBeNull();

    // More reports after completion change nothing on record.
    await sendProgress(lessonId, 4);
    await settle();

    const completions = await prisma.courseCompletion.findMany();
    expect(completions).toHaveLength(1);
    expect(completions[0]).toMatchObject({
      userId: user.id,
      courseId: course.id,
      courseTitle: "Club Officer Basics",
      name: "Ada Learner",
      clubNumber: "9682",
      district: "74",
    });
    expect(completions[0].certificateCode).toMatch(/^TLI-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(testState.sentEmails).toHaveLength(1);
    expect(testState.sentEmails[0].to).toBe(user.email);
    expect(testState.sentEmails[0].text).toContain(completions[0].certificateCode);
  });

  test("does not complete a course that needs an attestation", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ requireAttestation: true });

    const result = await sendProgress(course.lessons[0].id, 4);
    expect(result.body.lessonProgress.completed).toBe(true);
    expect(result.body.courseProgress.status).toBe("IN_PROGRESS");
    expect(await prisma.courseCompletion.count()).toBe(0);
  });
});

describe("completeCourse", () => {
  test("records one completion when two requests finish the course at once", async () => {
    const user = await createUser();
    const course = await createCourse();
    const progress = await prisma.courseProgress.create({
      data: { userId: user.id, courseId: course.id, status: "IN_PROGRESS" },
    });

    const results = await Promise.all([
      completeCourse(progress.id, user.id, course.id),
      completeCourse(progress.id, user.id, course.id),
      completeCourse(progress.id, user.id, course.id),
    ]);
    await settle();

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await prisma.courseCompletion.count()).toBe(1);
    expect(testState.sentEmails).toHaveLength(1);
  });
});
