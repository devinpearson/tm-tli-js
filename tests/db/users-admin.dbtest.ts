import { describe, expect, test } from "bun:test";

import {
  POST as mergeRoute,
  GET as previewMergeRoute,
} from "@/app/api/admin/users/[id]/merge/route";
import { PATCH as patchProfile } from "@/app/api/admin/users/[id]/route";
import { GET as listUsersRoute } from "@/app/api/admin/users/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import { getPublicVerification } from "@/lib/certificates";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  jsonRequest,
  prisma,
  request,
  routeParams,
  signIn,
  testState,
} from "./helpers";

async function listUsers(params: Record<string, string> = {}) {
  const response = await listUsersRoute(request(`/api/admin/users?${new URLSearchParams(params)}`));
  return { status: response.status, body: await response.json() };
}

const names = (body: { users: { name: string }[] }) => body.users.map((user) => user.name);

async function correct(userId: string, body: unknown) {
  const response = await patchProfile(
    jsonRequest(`/api/admin/users/${userId}`, body, "PATCH"),
    routeParams({ id: userId }),
  );
  return { status: response.status, body: await response.json() };
}

async function preview(keepId: string, duplicateId: string) {
  const response = await previewMergeRoute(
    request(`/api/admin/users/${keepId}/merge?duplicateId=${duplicateId}`),
    routeParams({ id: keepId }),
  );
  return { status: response.status, body: await response.json() };
}

async function merge(keepId: string, duplicateId: string, confirm: string) {
  const response = await mergeRoute(
    jsonRequest(`/api/admin/users/${keepId}/merge`, { duplicateId, confirm }),
    routeParams({ id: keepId }),
  );
  return { status: response.status, body: await response.json() };
}

function createRound(name = "Round 1") {
  return prisma.trainingRound.create({
    data: { name, startsOn: dayFromToday(-30), endsOn: dayFromToday(30) },
  });
}

function credit(
  userId: string,
  roundId: string,
  admin: { id: string },
  data: { clubNumber?: string; officerRole?: string; reason?: string } = {},
) {
  return prisma.trainingCredit.create({
    data: {
      userId,
      roundId,
      reason: data.reason ?? "Attended TLI Durban",
      name: "Someone",
      memberNumber: "PN-0",
      clubNumber: data.clubNumber ?? "9682",
      officerRole: data.officerRole ?? "Club Treasurer",
      createdById: admin.id,
      createdByName: "Admin <admin@example.test>",
    },
  });
}

describe("GET /api/admin/users: search, filters, paging", () => {
  test("refuses learners", async () => {
    signIn(await createUser());
    expect((await listUsers()).status).toBe(403);
  });

  test("searches name, email, member number and club, case-insensitively", async () => {
    const admin = await createAdmin({ name: "Zed Admin" });
    await createUser({
      name: "Ann Mokoena",
      email: "ann.m@example.test",
      memberNumber: "PN-777001",
      clubNumber: "9682",
      clubName: "Durban Speakers",
    });
    await createUser({ name: "Bongani Dube", clubNumber: "1234", clubName: "Pretoria Talkers" });
    signIn(admin);

    expect(names((await listUsers({ q: "ann" })).body)).toEqual(["Ann Mokoena"]);
    expect(names((await listUsers({ q: "ANN.M@EXAMPLE" })).body)).toEqual(["Ann Mokoena"]);
    expect(names((await listUsers({ q: "777001" })).body)).toEqual(["Ann Mokoena"]);
    expect(names((await listUsers({ q: "durban" })).body)).toEqual(["Ann Mokoena"]);
    expect(names((await listUsers({ q: "0009682" })).body)).toEqual(["Ann Mokoena"]);
    expect(names((await listUsers({ q: "pretoria dube" })).body)).toEqual(["Bongani Dube"]);
    expect(names((await listUsers({ q: "nobody-like-this" })).body)).toEqual([]);
  });

  test("filters by role, officer role, place, club and leader access", async () => {
    const admin = await createAdmin({ name: "Admin A" });
    const president = await createUser({
      name: "Pres",
      officerRole: "Club President",
      district: "74",
      division: "D",
      area: "01",
      clubNumber: "9682",
    });
    await createUser({
      name: "Treasurer",
      officerRole: "Club Treasurer",
      district: "74",
      division: "B",
      area: "02",
      clubNumber: "1234",
    });
    await createUser({ name: "No Role", district: "9" });
    await prisma.leaderScope.create({
      data: { userId: president.id, level: "AREA", district: "74", division: "D", area: "01" },
    });
    signIn(admin);

    expect(names((await listUsers({ role: "ADMIN" })).body)).toEqual(["Admin A"]);
    expect(names((await listUsers({ officerRole: "Club Treasurer" })).body)).toEqual(["Treasurer"]);
    expect(names((await listUsers({ officerRole: "none" })).body)).toEqual(["Admin A", "No Role"]);
    expect(names((await listUsers({ district: "074" })).body)).toEqual(["Pres", "Treasurer"]);
    expect(names((await listUsers({ district: "74", division: "d", area: "1" })).body)).toEqual([
      "Pres",
    ]);
    expect(names((await listUsers({ club: "01234" })).body)).toEqual(["Treasurer"]);
    const leaders = (await listUsers({ leader: "1" })).body;
    expect(names(leaders)).toEqual(["Pres"]);
    expect(leaders.users[0].hasLeaderAccess).toBe(true);
  });

  test("pages and sorts, with last activity", async () => {
    const admin = await createAdmin({ name: "A Admin" });
    const course = await createCourse();
    for (let i = 1; i <= 5; i += 1) {
      await createUser({
        name: `User ${i}`,
        createdAt: new Date(Date.UTC(2026, 0, i)),
      });
    }
    const active = await prisma.user.findFirstOrThrow({ where: { name: "User 2" } });
    await prisma.courseProgress.create({
      data: { userId: active.id, courseId: course.id, status: "IN_PROGRESS" },
    });
    signIn(admin);

    const first = (await listUsers({ pageSize: "2" })).body;
    expect(names(first)).toEqual(["A Admin", "User 1"]);
    expect(first.pagination).toMatchObject({ page: 1, pageCount: 3, total: 6, from: 1, to: 2 });

    const second = (await listUsers({ pageSize: "2", page: "2" })).body;
    expect(names(second)).toEqual(["User 2", "User 3"]);
    expect(second.users[0].lastActivityAt).not.toBeNull();
    expect(second.users[1].lastActivityAt).toBeNull();

    // Past the end goes to the last page.
    expect(names((await listUsers({ pageSize: "2", page: "99" })).body)).toEqual([
      "User 4",
      "User 5",
    ]);

    const newest = (await listUsers({ sort: "newest", q: "user" })).body;
    expect(names(newest)).toEqual(["User 5", "User 4", "User 3", "User 2", "User 1"]);
  });
});

describe("PATCH /api/admin/users/:id: correcting club and officer role", () => {
  test("updates the profile, audits before → after and leaves snapshots alone", async () => {
    const admin = await createAdmin({ name: "Grace Admin", email: "grace@example.test" });
    const person = await createUser({
      name: "Sipho",
      email: "sipho@example.test",
      clubNumber: "9682",
      clubName: "Durban Speakers",
      district: "74",
      division: "D",
      area: "01",
      officerRole: "Club Treasurer",
    });
    const course = await createCourse({ officerTraining: true });
    const { completion } = await createCompletion(person, course, new Date());
    const round = await createRound();
    const earned = await credit(person.id, round.id, admin);
    testState.clubLookup = async (clubNumber) =>
      clubNumber === "1234"
        ? {
            clubNumber: "1234",
            clubName: "Pretoria Talkers",
            district: "74",
            division: "B",
            area: "02",
            status: "Active",
          }
        : null;
    signIn(admin);

    const result = await correct(person.id, { clubNumber: "01234", officerRole: "Club President" });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      clubNumber: "1234",
      clubName: "Pretoria Talkers",
      division: "B",
      area: "02",
      officerRole: "Club President",
      changed: true,
    });

    const audit = await prisma.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: AUDIT_ACTIONS.userProfile,
      actorId: admin.id,
      targetUserId: person.id,
    });
    expect(audit[0].summary).toContain(
      "club from Durban Speakers (#9682), District 74 · Division D · Area 01 to Pretoria Talkers (#1234)",
    );
    expect(audit[0].summary).toContain("officer role from Club Treasurer to Club President");

    // Snapshots keep the club and role they were earned under.
    expect(
      await prisma.courseCompletion.findUniqueOrThrow({ where: { id: completion.id } }),
    ).toMatchObject({ clubNumber: completion.clubNumber, officerRole: "Club Treasurer" });
    expect(
      await prisma.trainingCredit.findUniqueOrThrow({ where: { id: earned.id } }),
    ).toMatchObject({ clubNumber: "9682", officerRole: "Club Treasurer" });

    // Saving the same again changes nothing and isn't audited.
    const again = await correct(person.id, { clubNumber: "1234", officerRole: "Club President" });
    expect(again.body.changed).toBe(false);
    expect(await prisma.auditLog.count()).toBe(1);
  });

  test("refuses an unknown club, an unknown role, learners and unknown people", async () => {
    const admin = await createAdmin();
    const person = await createUser();
    signIn(admin);

    const unknownClub = await correct(person.id, { clubNumber: "5555", officerRole: "" });
    expect(unknownClub.status).toBe(400);
    expect(unknownClub.body.error).toContain("no Toastmasters club number 5555");
    expect((await correct(person.id, { clubNumber: "", officerRole: "Emperor" })).status).toBe(400);
    expect((await correct("nope", { clubNumber: "", officerRole: "" })).status).toBe(404);

    signIn(person);
    expect((await correct(person.id, { clubNumber: "", officerRole: "" })).status).toBe(403);
    expect(await prisma.auditLog.count()).toBe(0);
  });

  test("clears the club, keeping a district typed for no club", async () => {
    const admin = await createAdmin();
    const person = await createUser({ clubNumber: "9682", clubName: "X", district: "74" });
    signIn(admin);
    const result = await correct(person.id, { clubNumber: "", district: "74", officerRole: "" });
    expect(result.body).toMatchObject({ clubNumber: null, clubName: null, district: "74" });
  });
});

describe("merging a duplicate account", () => {
  async function setUp() {
    const admin = await createAdmin({ name: "Grace Admin", email: "grace@example.test" });
    const keep = await createUser({
      name: "Ann Keep",
      email: "ann@example.test",
      memberNumber: "PN-500001",
    });
    const duplicate = await createUser({
      name: "Ann Dup",
      email: "ann.dup@example.test",
      memberNumber: "PN-500002",
      clubNumber: "9682",
      officerRole: "Club President",
    });
    return { admin, keep, duplicate };
  }

  test("moves everything, resolves conflicts, deletes the duplicate and audits it", async () => {
    const { admin, keep, duplicate } = await setUp();
    const shared = await createCourse({
      title: "Shared course",
      requireAttestation: true,
      lessons: [{ durationSeconds: 100 }, { durationSeconds: 100 }],
    });
    const onlyDup = await createCourse({ title: "Only on duplicate" });
    const [l1, l2] = shared.lessons;

    // Kept account: in progress on the shared course with an attestation, half of lesson 1.
    const keepProgress = await prisma.courseProgress.create({
      data: {
        userId: keep.id,
        courseId: shared.id,
        status: "IN_PROGRESS",
        totalPlayedSeconds: 400,
        attestation: { create: {} },
      },
    });
    await prisma.lessonProgress.create({
      data: { userId: keep.id, lessonId: l1.id, playedSeconds: 50, percentComplete: 50 },
    });
    // Duplicate: completed the shared course (with a certificate), all of lesson 1 and 2.
    const { completion } = await createCompletion(duplicate, shared, new Date(), "TLI-MRG1-AAAA");
    await prisma.lessonProgress.createMany({
      data: [
        {
          userId: duplicate.id,
          lessonId: l1.id,
          playedSeconds: 100,
          percentComplete: 100,
          completed: true,
        },
        {
          userId: duplicate.id,
          lessonId: l2.id,
          playedSeconds: 100,
          percentComplete: 100,
          completed: true,
        },
      ],
    });
    await prisma.courseProgress.create({
      data: { userId: duplicate.id, courseId: onlyDup.id, status: "IN_PROGRESS" },
    });
    await prisma.quizAttempt.create({
      data: {
        userId: duplicate.id,
        lessonId: l2.id,
        scorePercent: 90,
        passed: true,
        answers: {},
      },
    });
    // Credits: both in round 1 (keep's stays), only the duplicate in round 2 (moves).
    const round1 = await createRound("Round 1");
    const round2 = await prisma.trainingRound.create({
      data: { name: "Round 2", startsOn: dayFromToday(-400), endsOn: dayFromToday(-300) },
    });
    const keepCredit = await credit(keep.id, round1.id, admin, { reason: "Kept credit" });
    const dropCredit = await credit(duplicate.id, round1.id, admin);
    const moveCredit = await credit(duplicate.id, round2.id, admin);
    // Leader scopes: the same area (dropped) and a division (moved).
    await prisma.leaderScope.create({
      data: { userId: keep.id, level: "AREA", district: "74", division: "D", area: "01" },
    });
    await prisma.leaderScope.createMany({
      data: [
        { userId: duplicate.id, level: "AREA", district: "74", division: "D", area: "01" },
        { userId: duplicate.id, level: "DIVISION", district: "74", division: "B" },
      ],
    });
    const earlierAudit = await prisma.auditLog.create({
      data: {
        actorId: admin.id,
        actorName: "Grace Admin <grace@example.test>",
        action: AUDIT_ACTIONS.userRole,
        targetUserId: duplicate.id,
        summary: "Earlier change",
      },
    });
    await prisma.account.create({
      data: {
        userId: duplicate.id,
        type: "email",
        provider: "nodemailer",
        providerAccountId: duplicate.email,
      },
    });
    await prisma.verificationToken.create({
      data: { identifier: duplicate.email, token: "tok-dup", expires: dayFromToday(1) },
    });
    signIn(admin);

    // Preview first: nothing changes.
    const planned = await preview(keep.id, duplicate.id);
    expect(planned.status).toBe(200);
    expect(planned.body.counts).toMatchObject({
      courses: 2,
      courseConflicts: 1,
      lessons: 1,
      lessonsCombined: 1,
      completions: 1,
      quizAttempts: 1,
      trainingCredits: 1,
      trainingCreditsDropped: 1,
      leaderScopes: 1,
      leaderScopesDropped: 1,
    });
    expect(planned.body.courseConflicts).toEqual([
      {
        courseTitle: "Shared course",
        winner: "duplicate",
        keptStatus: "COMPLETED",
        droppedStatus: "IN_PROGRESS",
      },
    ]);
    expect(planned.body.droppedCredits).toEqual(["Round 1"]);
    expect(await prisma.user.count({ where: { id: duplicate.id } })).toBe(1);

    // A wrong confirmation is refused.
    expect((await merge(keep.id, duplicate.id, keep.email)).status).toBe(400);

    const result = await merge(keep.id, duplicate.id, " ANN.DUP@example.test ");
    expect(result.status).toBe(200);

    // The duplicate and its sign-in records are gone.
    expect(await prisma.user.findUnique({ where: { id: duplicate.id } })).toBeNull();
    expect(await prisma.account.count()).toBe(0);
    expect(await prisma.verificationToken.count()).toBe(0);

    // Course progress: the completed one won and took the attestation and the larger watch time.
    const progress = await prisma.courseProgress.findMany({
      where: { userId: keep.id },
      include: { attestation: true },
      orderBy: { createdAt: "asc" },
    });
    expect(progress).toHaveLength(2);
    const sharedProgress = progress.find((row) => row.courseId === shared.id);
    expect(sharedProgress).toMatchObject({ status: "COMPLETED", totalPlayedSeconds: 400 });
    expect(sharedProgress?.id).not.toBe(keepProgress.id);
    expect(sharedProgress?.attestation).not.toBeNull();
    expect(progress.some((row) => row.courseId === onlyDup.id)).toBe(true);

    // Lesson progress: combined per lesson.
    const lessons = await prisma.lessonProgress.findMany({ where: { userId: keep.id } });
    expect(lessons).toHaveLength(2);
    expect(lessons.find((row) => row.lessonId === l1.id)).toMatchObject({
      playedSeconds: 100,
      percentComplete: 100,
      completed: true,
    });
    expect(await prisma.lessonProgress.count()).toBe(2);

    // The completion moved, its snapshot unchanged, and the certificate still verifies.
    const moved = await prisma.courseCompletion.findUniqueOrThrow({ where: { id: completion.id } });
    expect(moved).toMatchObject({
      userId: keep.id,
      name: "Ann Dup",
      memberNumber: "PN-500002",
      certificateCode: "TLI-MRG1-AAAA",
    });
    expect(await getPublicVerification("TLI-MRG1-AAAA")).toMatchObject({
      courseTitle: "Shared course",
    });

    expect(await prisma.quizAttempt.count({ where: { userId: keep.id } })).toBe(1);

    // Credits: the kept account's for round 1 stays, the duplicate's round 2 credit moved.
    const credits = await prisma.trainingCredit.findMany({ where: { userId: keep.id } });
    expect(credits.map((row) => row.id).sort()).toEqual([keepCredit.id, moveCredit.id].sort());
    expect(await prisma.trainingCredit.findUnique({ where: { id: dropCredit.id } })).toBeNull();

    // Leader scopes: no duplicate area; the division moved.
    const scopes = await prisma.leaderScope.findMany({ where: { userId: keep.id } });
    expect(scopes.map((scope) => scope.level).sort()).toEqual(["AREA", "DIVISION"]);
    expect(await prisma.leaderScope.count()).toBe(2);

    // Audit: the earlier entry now points at the kept account; one merge entry with the details.
    expect(
      await prisma.auditLog.findUniqueOrThrow({ where: { id: earlierAudit.id } }),
    ).toMatchObject({ targetUserId: keep.id, summary: "Earlier change" });
    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.userMerge },
    });
    expect(entry).toMatchObject({ actorId: admin.id, targetUserId: keep.id });
    expect(entry.summary).toContain("Merged Ann Dup <ann.dup@example.test>, member #PN-500002");
    expect(entry.summary).toContain("into Ann Keep <ann@example.test>, member #PN-500001");
    expect(entry.summary).toContain("Moved 1 completion, 2 course progresses");
    expect(entry.summary).toContain("“Round 1” (already credited)");
    expect(result.body.summary).toBe(entry.summary);

    // The kept account's own profile is unchanged.
    expect(await prisma.user.findUniqueOrThrow({ where: { id: keep.id } })).toMatchObject({
      email: "ann@example.test",
      memberNumber: "PN-500001",
      clubNumber: null,
    });
  });

  test("keeps the kept account's progress when it's further along", async () => {
    const { admin, keep, duplicate } = await setUp();
    const course = await createCourse();
    const { progress } = await createCompletion(keep, course, new Date());
    await prisma.courseProgress.create({
      data: { userId: duplicate.id, courseId: course.id, status: "IN_PROGRESS" },
    });
    signIn(admin);

    expect((await merge(keep.id, duplicate.id, duplicate.email)).status).toBe(200);
    const rows = await prisma.courseProgress.findMany();
    expect(rows.map((row) => row.id)).toEqual([progress.id]);
  });

  test("refuses merging into itself, an admin duplicate, a learner and unknown accounts", async () => {
    const { admin, keep, duplicate } = await setUp();
    const otherAdmin = await createAdmin({ email: "other.admin@example.test" });
    signIn(admin);

    const self = await merge(keep.id, keep.id, keep.email);
    expect(self.status).toBe(400);
    expect(self.body.error).toContain("merged into itself");
    expect((await preview(keep.id, keep.id)).status).toBe(400);

    const adminDuplicate = await merge(keep.id, otherAdmin.id, otherAdmin.email);
    expect(adminDuplicate.status).toBe(409);
    expect(adminDuplicate.body.error).toContain("admin");

    expect((await merge(keep.id, "missing", "x@example.test")).status).toBe(404);
    expect((await merge("missing", duplicate.id, duplicate.email)).status).toBe(404);

    signIn(keep);
    expect((await merge(keep.id, duplicate.id, duplicate.email)).status).toBe(403);
    expect((await preview(keep.id, duplicate.id)).status).toBe(403);

    expect(await prisma.user.count()).toBe(4);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
