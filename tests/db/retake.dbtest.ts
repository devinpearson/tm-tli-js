import { describe, expect, test } from "bun:test";

import { POST } from "@/app/api/courses/[courseId]/retake/route";

import {
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  prisma,
  request,
  routeParams,
  signIn,
  watchLessons,
} from "./helpers";

async function retake(courseId: string) {
  const response = await POST(
    request(`/api/courses/${courseId}/retake`, { method: "POST" }),
    routeParams({ courseId }),
  );
  return { status: response.status, body: await response.json() };
}

async function currentRound() {
  return prisma.trainingRound.create({
    data: { name: "Current round", startsOn: dayFromToday(-10), endsOn: dayFromToday(10) },
  });
}

describe("POST /api/courses/[courseId]/retake", () => {
  test("needs a session", async () => {
    const course = await createCourse({ officerTraining: true });
    expect((await retake(course.id)).status).toBe(401);
  });

  test("restarts an officer-training course completed in an earlier round, keeping the completion", async () => {
    const user = await createUser();
    signIn(user);
    await currentRound();
    const course = await createCourse({ officerTraining: true, requireAttestation: true });
    const { progress } = await createCompletion(user, course, dayFromToday(-100));
    await prisma.attestation.create({ data: { courseProgressId: progress.id } });
    await watchLessons(user.id, course.lessons);

    const result = await retake(course.id);

    expect(result).toEqual({ status: 200, body: { success: true, roundName: "Current round" } });
    const stored = await prisma.courseProgress.findUniqueOrThrow({ where: { id: progress.id } });
    expect(stored).toMatchObject({
      status: "NOT_STARTED",
      completedAt: null,
      totalPlayedSeconds: 0,
      lastLessonId: null,
    });
    expect(await prisma.attestation.count()).toBe(0);
    expect(await prisma.lessonProgress.count()).toBe(0);
    expect(await prisma.courseCompletion.count()).toBe(1);
  });

  test("refuses when the course was already completed in the current round", async () => {
    const user = await createUser();
    signIn(user);
    await currentRound();
    const course = await createCourse({ officerTraining: true });
    await createCompletion(user, course, new Date());

    const result = await retake(course.id);

    expect(result.status).toBe(409);
    const stored = await prisma.courseProgress.findFirstOrThrow();
    expect(stored.status).toBe("COMPLETED");
  });

  test("refuses a course that isn't officer training, or when no round is running", async () => {
    const user = await createUser();
    signIn(user);
    const ordinary = await createCourse({ officerTraining: false });
    const officer = await createCourse({ officerTraining: true });
    await createCompletion(user, ordinary, dayFromToday(-100));
    await createCompletion(user, officer, dayFromToday(-100));

    // No round today.
    expect((await retake(officer.id)).status).toBe(409);

    await currentRound();
    expect((await retake(ordinary.id)).status).toBe(409);
    expect(await prisma.courseProgress.count({ where: { status: "COMPLETED" } })).toBe(2);
  });

  test("refuses an officer-training course that has been unpublished", async () => {
    const user = await createUser();
    signIn(user);
    const draft = await createCourse({ officerTraining: true, published: false });
    await createCompletion(user, draft, dayFromToday(-100));
    await currentRound();

    expect((await retake(draft.id)).status).toBe(409);
    expect(await prisma.courseProgress.count({ where: { status: "COMPLETED" } })).toBe(1);
  });

  test("refuses a course that hasn't been completed", async () => {
    const user = await createUser();
    signIn(user);
    await currentRound();
    const course = await createCourse({ officerTraining: true });
    await prisma.courseProgress.create({
      data: { userId: user.id, courseId: course.id, status: "IN_PROGRESS" },
    });

    expect((await retake(course.id)).status).toBe(409);
  });
});
