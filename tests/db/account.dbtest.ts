import { describe, expect, test } from "bun:test";
import { GET as exportData } from "@/app/api/account/export/route";
import { DELETE } from "@/app/api/account/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import { getPublicVerification } from "@/lib/certificates";
import { DELETION_MESSAGES } from "@/lib/legal";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  jsonRequest,
  prisma,
  signIn,
  watchLessons,
} from "./helpers";

/** A learner with progress, a quiz attempt and a completion in one course. */
async function learnerWithHistory(email: string) {
  const user = await createUser({ email, termsVersion: "2026-11-26", termsAcceptedAt: new Date() });
  const course = await createCourse({ title: `Course for ${email}` });
  await watchLessons(user.id, course.lessons);
  await prisma.quizAttempt.create({
    data: {
      userId: user.id,
      lessonId: course.lessons[0].id,
      scorePercent: 80,
      passed: true,
      answers: { q1: "a" },
    },
  });
  const { completion } = await createCompletion(user, course, new Date("2026-11-01T10:00:00Z"));
  return { user, course, completion };
}

async function deleteAccount(body: unknown, cookie?: string) {
  const req = jsonRequest("/api/account", body, "DELETE");
  if (cookie) req.headers.set("cookie", cookie);
  const response = await DELETE(req);
  return { response, status: response.status, body: await response.json() };
}

describe("GET /api/account/export", () => {
  test("needs a session", async () => {
    const response = await exportData();
    expect(response.status).toBe(401);
  });

  test("downloads the person's own data as a JSON attachment", async () => {
    const { user, completion } = await learnerWithHistory("pat@example.test");
    signIn(user);

    const response = await exportData();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="tli-training-data-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");

    const data = await response.json();
    expect(data.profile).toMatchObject({
      id: user.id,
      email: "pat@example.test",
      memberNumber: user.memberNumber,
      termsVersion: "2026-11-26",
    });
    expect(data.courseProgress).toHaveLength(1);
    expect(data.courseProgress[0]).toMatchObject({ status: "COMPLETED" });
    expect(data.lessonProgress).toHaveLength(1);
    expect(data.lessonProgress[0]).toMatchObject({ lesson: "Lesson 1", completed: true });
    expect(data.quizAttempts).toEqual([
      expect.objectContaining({ scorePercent: 80, passed: true, answers: { q1: "a" } }),
    ]);
    expect(data.completions).toEqual([
      expect.objectContaining({ certificateCode: completion.certificateCode }),
    ]);
    expect(data.uploads).toEqual([]);
  });

  test("contains nothing about anyone else", async () => {
    const { user } = await learnerWithHistory("pat@example.test");
    const other = await learnerWithHistory("someone.else@example.test");
    const admin = await createAdmin();
    await prisma.auditLog.create({
      data: {
        actorId: admin.id,
        actorName: admin.email,
        action: AUDIT_ACTIONS.progressReset,
        targetUserId: user.id,
        summary: `Reset ${user.email}'s progress`,
      },
    });
    signIn(user);

    const text = await (await exportData()).text();

    expect(text).not.toContain("someone.else@example.test");
    expect(text).not.toContain(other.user.id);
    expect(text).not.toContain(other.user.memberNumber);
    expect(text).not.toContain(other.completion.certificateCode);
    expect(text).not.toContain(other.course.title);
    expect(text).not.toContain(admin.email);
  });

  test("includes an admin's uploads", async () => {
    const admin = await createAdmin();
    await prisma.upload.create({
      data: {
        storedName: "abc123.mp4",
        originalName: "welcome.mp4",
        contentType: "video/mp4",
        sizeBytes: 1234,
        uploadedById: admin.id,
      },
    });
    signIn(admin);

    const data = await (await exportData()).json();

    expect(data.uploads).toEqual([
      expect.objectContaining({ originalName: "welcome.mp4", sizeBytes: 1234 }),
    ]);
  });

  test("is rate limited per person", async () => {
    const user = await createUser();
    signIn(user);

    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await exportData()).status);

    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses[5]).toBe(429);
  });
});

describe("DELETE /api/account", () => {
  test("needs a session", async () => {
    const result = await deleteAccount({ confirmEmail: "x@example.test" });
    expect(result.status).toBe(401);
  });

  test("deletes the account and everything that belongs to it", async () => {
    const { user, course, completion } = await learnerWithHistory("pat@example.test");
    const other = await learnerWithHistory("someone.else@example.test");
    signIn(user);

    const result = await deleteAccount(
      { confirmEmail: " PAT@example.test " },
      "authjs.session-token=abc; authjs.session-token.1=def; theme=dark",
    );

    expect(result.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    expect(await prisma.courseProgress.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.lessonProgress.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.quizAttempt.count({ where: { userId: user.id } })).toBe(0);
    expect(
      await prisma.courseCompletion.findUnique({
        where: { certificateCode: completion.certificateCode },
      }),
    ).toBeNull();
    // The course and other people's records stay.
    expect(await prisma.course.findUnique({ where: { id: course.id } })).not.toBeNull();
    expect(await prisma.courseCompletion.count({ where: { userId: other.user.id } })).toBe(1);

    // The session cookies are cleared, chunks included; other cookies are left alone.
    const cleared = result.response.headers.getSetCookie();
    for (const name of [
      "authjs.session-token",
      "authjs.session-token.1",
      "__Secure-authjs.session-token",
    ]) {
      expect(cleared.some((line) => line.startsWith(`${name}=;`) && /Max-Age=0/i.test(line))).toBe(
        true,
      );
    }
    expect(cleared.some((line) => line.startsWith("theme="))).toBe(false);
  });

  test("records the deletion in the audit log, with the name kept as text", async () => {
    const { user } = await learnerWithHistory("pat@example.test");
    signIn(user);

    await deleteAccount({ confirmEmail: "pat@example.test" });

    const entries = await prisma.auditLog.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: AUDIT_ACTIONS.accountDelete,
      actorId: null,
      actorName: `${user.name} <pat@example.test>`,
      targetUserId: user.id,
    });
    expect(entries[0].summary).toContain("deleted their own account");
    expect(entries[0].summary).toContain("1 certificate deleted");
  });

  test("keeps an admin's audit entries and uploads, without the account", async () => {
    const admin = await createAdmin({ email: "admin.one@example.test" });
    await createAdmin();
    await prisma.auditLog.create({
      data: {
        actorId: admin.id,
        actorName: "Admin One <admin.one@example.test>",
        action: AUDIT_ACTIONS.userRole,
        summary: "Changed someone",
      },
    });
    const upload = await prisma.upload.create({
      data: {
        storedName: "kept.pdf",
        originalName: "kept.pdf",
        contentType: "application/pdf",
        sizeBytes: 10,
        uploadedById: admin.id,
      },
    });
    signIn(admin);

    const result = await deleteAccount({ confirmEmail: "admin.one@example.test" });

    expect(result.status).toBe(200);
    const earlier = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.userRole },
    });
    expect(earlier).toMatchObject({
      actorId: null,
      actorName: "Admin One <admin.one@example.test>",
    });
    expect(await prisma.upload.findUniqueOrThrow({ where: { id: upload.id } })).toMatchObject({
      uploadedById: null,
    });
  });

  test("refuses the wrong confirmation", async () => {
    const user = await createUser({ email: "pat@example.test" });
    signIn(user);

    for (const body of [{ confirmEmail: "someone@example.test" }, { confirmEmail: "" }, {}]) {
      const result = await deleteAccount(body);
      expect(result.status).toBe(400);
      expect(result.body.error).toBe(DELETION_MESSAGES.wrongConfirmation);
    }
    expect(await prisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
    expect(await prisma.auditLog.count()).toBe(0);
  });

  test("refuses to delete the last admin", async () => {
    const admin = await createAdmin({ email: "only.admin@example.test" });
    await createUser();
    signIn(admin);

    const result = await deleteAccount({ confirmEmail: "only.admin@example.test" });

    expect(result.status).toBe(409);
    expect(result.body.error).toBe(DELETION_MESSAGES.lastAdmin);
    expect(await prisma.user.findUnique({ where: { id: admin.id } })).not.toBeNull();
    expect(await prisma.auditLog.count()).toBe(0);
  });

  test("an admin may delete their account while another admin remains", async () => {
    const admin = await createAdmin({ email: "admin.a@example.test" });
    await createAdmin();
    signIn(admin);

    const result = await deleteAccount({ confirmEmail: "admin.a@example.test" });

    expect(result.status).toBe(200);
    expect(await prisma.user.count({ where: { role: "ADMIN" } })).toBe(1);
  });

  test("a deleted account's certificate no longer verifies", async () => {
    const { user, completion } = await learnerWithHistory("pat@example.test");
    signIn(user);
    await deleteAccount({ confirmEmail: "pat@example.test" });

    expect(await getPublicVerification(completion.certificateCode)).toBeNull();
    expect(
      await prisma.courseCompletion.count({
        where: { certificateCode: completion.certificateCode },
      }),
    ).toBe(0);
  });
});
