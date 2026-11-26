import { describe, expect, test } from "bun:test";

import { POST } from "@/app/api/attestation/route";
import { ATTESTATION_VERSION } from "@/lib/constants";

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

async function attest(courseId: string) {
  const response = await POST(jsonRequest("/api/attestation", { courseId }));
  return { status: response.status, body: await response.json() };
}

async function startCourse(userId: string, courseId: string) {
  return prisma.courseProgress.create({ data: { userId, courseId, status: "IN_PROGRESS" } });
}

describe("POST /api/attestation", () => {
  test("needs a session", async () => {
    const course = await createCourse({ requireAttestation: true });
    expect((await attest(course.id)).status).toBe(401);
  });

  test("refuses a missing course, one without attestation, and one not started", async () => {
    const user = await createUser();
    signIn(user);
    const noAttestation = await createCourse({ requireAttestation: false });
    const notStarted = await createCourse({ requireAttestation: true });

    expect((await attest("no-such-course")).status).toBe(404);
    // A draft can't be completed, not even by attesting to it directly.
    const draft = await createCourse({ requireAttestation: true, published: false });
    expect((await attest(draft.id)).status).toBe(404);
    const without = await attest(noAttestation.id);
    expect(without.status).toBe(400);
    expect(without.body.error).toBe("This course does not require attestation.");
    const unstarted = await attest(notStarted.id);
    expect(unstarted.status).toBe(400);
    expect(unstarted.body.error).toBe("Start the course before attesting.");
    expect(await prisma.attestation.count()).toBe(0);
  });

  test("refuses while required lessons are unwatched", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ requireAttestation: true, lessons: [{}, {}] });
    await startCourse(user.id, course.id);
    await watchLessons(user.id, [course.lessons[0]]);

    const result = await attest(course.id);

    expect(result.status).toBe(400);
    expect(result.body.error).toBe("Complete all required lessons before attesting.");
    expect(result.body.reasons).toContain('Lesson "Lesson 2" has not met the watch requirement.');
    expect(result.body.reasons).not.toContain("Course attestation is required.");
    expect(await prisma.attestation.count()).toBe(0);
  });

  test("ignores optional lessons", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({
      requireAttestation: true,
      lessons: [{}, { required: false }],
    });
    await startCourse(user.id, course.id);
    await watchLessons(user.id, [course.lessons[0]]);

    expect((await attest(course.id)).status).toBe(200);
    expect(await prisma.courseCompletion.count()).toBe(1);
  });

  test("records the attestation and completes the course once", async () => {
    const user = await createUser();
    signIn(user);
    const course = await createCourse({ requireAttestation: true });
    const progress = await startCourse(user.id, course.id);
    await watchLessons(user.id, course.lessons);

    const result = await attest(course.id);
    expect(result).toEqual({ status: 200, body: { success: true } });

    const attestation = await prisma.attestation.findUniqueOrThrow({
      where: { courseProgressId: progress.id },
    });
    expect(attestation.statementVersion).toBe(ATTESTATION_VERSION);
    const stored = await prisma.courseProgress.findUniqueOrThrow({ where: { id: progress.id } });
    expect(stored.status).toBe("COMPLETED");
    expect(stored.completedAt).not.toBeNull();

    const again = await attest(course.id);
    expect(again.body).toEqual({ success: true, alreadyCompleted: true });
    await settle();
    expect(await prisma.attestation.count()).toBe(1);
    expect(await prisma.courseCompletion.count()).toBe(1);
    expect(testState.sentEmails).toHaveLength(1);
  });
});
