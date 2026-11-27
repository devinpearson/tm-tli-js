import { describe, expect, test } from "bun:test";

import { GET as getReport, DELETE as resetProgress } from "@/app/api/admin/reports/route";
import { PATCH as changeRole, GET as getUsers } from "@/app/api/admin/users/route";
import { AUDIT_ACTIONS } from "@/lib/audit";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  jsonRequest,
  prisma,
  request,
  signIn,
  watchLessons,
} from "./helpers";

async function patchRole(userId: string, role: string) {
  const response = await changeRole(jsonRequest("/api/admin/users", { userId, role }, "PATCH"));
  return { status: response.status, body: await response.json() };
}

function listUsers() {
  return getUsers(request("/api/admin/users"));
}

async function reset(params: Record<string, string>) {
  const query = new URLSearchParams(params);
  const response = await resetProgress(
    request(`/api/admin/reports?${query}`, { method: "DELETE" }),
  );
  return { status: response.status, body: await response.json() };
}

describe("requireAdmin on the admin APIs", () => {
  test("refuses no session and a learner", async () => {
    expect((await listUsers()).status).toBe(403);
    const learner = await createUser();
    signIn(learner);
    expect((await listUsers()).status).toBe(403);
  });

  test("refuses an admin demoted since signing in, whose session still says ADMIN", async () => {
    const admin = await createAdmin();
    signIn(admin);
    expect((await listUsers()).status).toBe(200);

    await prisma.user.update({ where: { id: admin.id }, data: { role: "LEARNER" } });

    expect((await listUsers()).status).toBe(403);
    expect((await getReport(request("/api/admin/reports"))).status).toBe(403);
    expect((await patchRole(admin.id, "ADMIN")).status).toBe(403);
    expect((await reset({ userId: admin.id, courseId: "x" })).status).toBe(403);
  });

  test("refuses an admin whose account was deleted", async () => {
    const admin = await createAdmin();
    signIn(admin);
    await prisma.user.delete({ where: { id: admin.id } });
    expect((await listUsers()).status).toBe(403);
  });
});

describe("GET /api/admin/users", () => {
  test("explains which admins can't be demoted", async () => {
    const admin = await createAdmin({ name: "A Only Admin" });
    await createAdmin({ name: "B Listed", email: "listed-admin@example.test" });
    await createUser({ name: "C Learner" });
    signIn(admin);

    const { users } = await (await listUsers()).json();

    expect(users.map((user: { name: string }) => user.name)).toEqual([
      "A Only Admin",
      "B Listed",
      "C Learner",
    ]);
    expect(users[0].demotionBlock).toBeNull();
    expect(users[1]).toMatchObject({ listedInAdminEmails: true, demotionBlock: "ADMIN_EMAILS" });
    expect(users[2].demotionBlock).toBeNull();
  });
});

describe("PATCH /api/admin/users", () => {
  test("promotes a learner and records who did it", async () => {
    const admin = await createAdmin({ name: "Grace Admin", email: "grace@example.test" });
    const learner = await createUser({ name: "Lin Learner", email: "lin@example.test" });
    signIn(admin);

    const result = await patchRole(learner.id, "ADMIN");

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ id: learner.id, role: "ADMIN", demotionBlock: null });
    const entries = await prisma.auditLog.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: admin.id,
      actorName: "Grace Admin <grace@example.test>",
      action: AUDIT_ACTIONS.userRole,
      targetUserId: learner.id,
      summary: "Changed Lin Learner <lin@example.test> from Learner to Admin.",
    });
  });

  test("demotes one of two admins, with an audit entry", async () => {
    const admin = await createAdmin();
    const other = await createAdmin();
    signIn(admin);

    const result = await patchRole(other.id, "LEARNER");

    expect(result.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).role).toBe("LEARNER");
    expect(await prisma.auditLog.count({ where: { action: AUDIT_ACTIONS.userRole } })).toBe(1);
  });

  test("refuses to demote the last admin", async () => {
    const admin = await createAdmin();
    signIn(admin);

    const result = await patchRole(admin.id, "LEARNER");

    expect(result.status).toBe(409);
    expect(result.body.error).toContain("only admin");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBe("ADMIN");
    expect(await prisma.auditLog.count()).toBe(0);
  });

  test("refuses to demote an admin listed in ADMIN_EMAILS", async () => {
    const admin = await createAdmin();
    const listed = await createAdmin({ email: "listed-admin@example.test" });
    signIn(admin);

    const result = await patchRole(listed.id, "LEARNER");

    expect(result.status).toBe(409);
    expect(result.body.error).toContain("ADMIN_EMAILS");
    expect(await prisma.auditLog.count()).toBe(0);
  });

  test("writes no audit entry when the role doesn't change", async () => {
    const admin = await createAdmin();
    const learner = await createUser();
    signIn(admin);

    expect((await patchRole(learner.id, "LEARNER")).status).toBe(200);
    expect(await prisma.auditLog.count()).toBe(0);
  });

  test("answers 404 for an unknown user and 400 for an unknown role", async () => {
    const admin = await createAdmin();
    signIn(admin);

    expect((await patchRole("no-such-user", "ADMIN")).status).toBe(404);
    const invalid = await patchRole(admin.id, "OWNER");
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe("Role must be LEARNER or ADMIN");
  });
});

describe("/api/admin/reports", () => {
  test("lists a learner's progress", async () => {
    const admin = await createAdmin();
    const learner = await createUser({ name: "Rae Reported" });
    const course = await createCourse();
    await prisma.courseProgress.create({
      data: { userId: learner.id, courseId: course.id, status: "IN_PROGRESS" },
    });
    signIn(admin);

    const data = await (await getReport(request("/api/admin/reports"))).json();

    expect(data.pagination.total).toBe(1);
    expect(data.rows[0]).toMatchObject({
      userId: learner.id,
      name: "Rae Reported",
      courseId: course.id,
      status: "IN_PROGRESS",
    });
  });

  test("resets one learner's progress, keeps their completions and records the reset", async () => {
    const admin = await createAdmin({ name: "Grace Admin", email: "grace@example.test" });
    const learner = await createUser({ name: "Lin Learner", email: "lin@example.test" });
    const bystander = await createUser();
    const course = await createCourse({ title: "Officer Basics", requireAttestation: true });
    const { progress } = await createCompletion(learner, course, new Date("2026-01-15T10:00:00Z"));
    await prisma.attestation.create({ data: { courseProgressId: progress.id } });
    await watchLessons(learner.id, course.lessons);
    await watchLessons(bystander.id, course.lessons);
    await prisma.courseProgress.create({ data: { userId: bystander.id, courseId: course.id } });
    signIn(admin);

    const result = await reset({ userId: learner.id, courseId: course.id });

    expect(result).toEqual({ status: 200, body: { success: true } });
    expect(await prisma.courseProgress.count({ where: { userId: learner.id } })).toBe(0);
    expect(await prisma.lessonProgress.count({ where: { userId: learner.id } })).toBe(0);
    expect(await prisma.attestation.count()).toBe(0);
    expect(await prisma.courseCompletion.count({ where: { userId: learner.id } })).toBe(1);
    // Nobody else's progress is touched.
    expect(await prisma.courseProgress.count({ where: { userId: bystander.id } })).toBe(1);
    expect(await prisma.lessonProgress.count({ where: { userId: bystander.id } })).toBe(1);

    const entries = await prisma.auditLog.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: admin.id,
      actorName: "Grace Admin <grace@example.test>",
      action: AUDIT_ACTIONS.progressReset,
      targetUserId: learner.id,
      courseId: course.id,
      summary:
        'Reset Lin Learner <lin@example.test>\'s progress in "Officer Basics" (was completed, 100%). 1 earlier completion kept on record.',
    });
  });

  test("refuses a reset with missing parameters or no enrolment, without an audit entry", async () => {
    const admin = await createAdmin();
    const learner = await createUser();
    const course = await createCourse();
    signIn(admin);

    expect((await reset({ userId: learner.id })).status).toBe(400);
    const notEnrolled = await reset({ userId: learner.id, courseId: course.id });
    expect(notEnrolled.status).toBe(404);
    expect(notEnrolled.body.error).toBe("This learner isn't enrolled in that course.");
    expect((await reset({ userId: "nobody", courseId: course.id })).status).toBe(404);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
