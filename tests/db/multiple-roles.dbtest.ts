import { beforeEach, describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";

import { PATCH as patchUser } from "@/app/api/admin/users/[id]/route";
import { PATCH as patchProfile } from "@/app/api/profile/route";
import { POST as register } from "@/app/api/register/route";
import { loadClubStatus } from "@/lib/club-status";
import { completeCourse } from "@/lib/completions";
import { loadLeaderView } from "@/lib/leader-scopes";
import { loadCanViewClub, loadMyClub } from "@/lib/my-club";
import { getLearnerCourses, getReportRows, loadVideoFileBytes } from "@/lib/queries";
import { userFieldsFromPending } from "@/lib/registration";
import { listUsersForAdmin, parseUserListQuery } from "@/lib/user-admin";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  jsonRequest,
  prisma,
  routeParams,
  settle,
  signIn,
  testState,
} from "./helpers";

async function json(response: Response) {
  return { status: response.status, body: await response.json() };
}

const registration = {
  memberNumber: "PN-6901",
  email: "double.up@example.test",
  name: "Dee Double",
  officerRole: "Club Secretary",
  additionalOfficerRoles: ["Club Treasurer"],
  // Club officers give their club (backlog 9.1).
  clubNumber: "9682",
  acceptTerms: true,
};

describe("registering with more than one role", () => {
  beforeEach(() => {
    testState.clubLookup = async () => ({
      clubNumber: "9682",
      clubName: "Speakers Corner",
      district: "74",
      division: "B",
      area: "03",
      status: "Active",
    });
  });

  test("the pending registration and then the user carry the additional roles", async () => {
    const result = await json(await register(jsonRequest("/api/register", registration)));
    expect(result.status).toBe(200);
    const pending = await prisma.pendingRegistration.findUniqueOrThrow({
      where: { email: "double.up@example.test" },
    });
    expect(pending.additionalOfficerRoles).toEqual(["Club Treasurer"]);

    // createUser in src/lib/auth.ts copies the pending registration with userFieldsFromPending.
    const user = await prisma.user.create({
      data: { email: pending.email, ...userFieldsFromPending(pending) },
    });
    expect(user).toMatchObject({
      officerRole: "Club Secretary",
      additionalOfficerRoles: ["Club Treasurer"],
    });
  });

  test("refuses unknown roles and too many; drops a repeat of the main role", async () => {
    const unknown = await json(
      await register(
        jsonRequest("/api/register", { ...registration, additionalOfficerRoles: ["Club Mascot"] }),
      ),
    );
    expect(unknown.status).toBe(400);
    const many = await json(
      await register(
        jsonRequest("/api/register", {
          ...registration,
          additionalOfficerRoles: [
            "Club Treasurer",
            "Club President",
            "Sergeant at Arms",
            "Vice President Education",
          ],
        }),
      ),
    );
    expect(many.status).toBe(400);
    expect(await prisma.pendingRegistration.count()).toBe(0);

    const repeat = await json(
      await register(
        jsonRequest("/api/register", {
          ...registration,
          additionalOfficerRoles: ["Club Secretary", "Club Treasurer"],
        }),
      ),
    );
    expect(repeat.status).toBe(200);
    expect((await prisma.pendingRegistration.findFirstOrThrow()).additionalOfficerRoles).toEqual([
      "Club Treasurer",
    ]);
  });

  test("registering without additional roles still works (the e2e journey)", async () => {
    const { additionalOfficerRoles: _, ...plain } = registration;
    expect((await register(jsonRequest("/api/register", plain))).status).toBe(200);
    expect((await prisma.pendingRegistration.findFirstOrThrow()).additionalOfficerRoles).toEqual(
      [],
    );
  });
});

describe("editing roles", () => {
  test("on the profile: set, kept when not sent, cleared with the main role", async () => {
    const user = await createUser({ name: "Pat", officerRole: "Club Secretary" });
    signIn(user);
    const patch = (body: Record<string, unknown>) =>
      patchProfile(jsonRequest("/api/profile", { name: "Pat", ...body }, "PATCH")).then(json);

    const set = await patch({
      officerRole: "Club Secretary",
      additionalOfficerRoles: ["Club Treasurer"],
    });
    expect(set.status).toBe(200);
    expect(set.body.additionalOfficerRoles).toEqual(["Club Treasurer"]);

    const kept = await patch({ officerRole: "Club Secretary" });
    expect(kept.body.additionalOfficerRoles).toEqual(["Club Treasurer"]);

    const refused = await patch({
      officerRole: "Club Secretary",
      additionalOfficerRoles: ["Nope"],
    });
    expect(refused.status).toBe(400);

    const cleared = await patch({ officerRole: "" });
    expect(cleared.body).toMatchObject({ officerRole: "", additionalOfficerRoles: [] });
  });

  test("by an admin: saved and audited with every role", async () => {
    const admin = await createAdmin({ email: "grace@example.test" });
    const person = await createUser({
      name: "Sipho",
      email: "sipho@example.test",
      officerRole: "Club Secretary",
    });
    signIn(admin);

    const result = await json(
      await patchUser(
        jsonRequest(
          `/api/admin/users/${person.id}`,
          {
            clubNumber: "",
            officerRole: "Club Secretary",
            additionalOfficerRoles: ["Club Treasurer"],
          },
          "PATCH",
        ),
        routeParams({ id: person.id }),
      ),
    );
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      changed: true,
      additionalOfficerRoles: ["Club Treasurer"],
    });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetUserId: person.id } });
    expect(audit.summary).toContain(
      "officer roles from Club Secretary to Club Secretary + Club Treasurer",
    );
  });
});

/** Club 2001: Dee holds Secretary and Treasurer; Pat is President. A round is open now. */
async function club() {
  const round = await prisma.trainingRound.create({
    data: { name: "Current round", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
  });
  const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
  const member = (data: Partial<User>) =>
    createUser({ clubNumber: "2001", clubName: "Double Speakers", district: "74", ...data });
  const dee = await member({
    name: "Dee Double",
    email: "dee@example.test",
    officerRole: "Club Secretary",
    additionalOfficerRoles: ["Club Treasurer"],
  });
  const pat = await member({
    name: "Pat President",
    email: "pat@example.test",
    officerRole: "Club President",
  });
  return { round, course, dee, pat };
}

describe("counting a person for each role", () => {
  test("a completion snapshots the additional roles", async () => {
    const { course, dee } = await club();
    const progress = await prisma.courseProgress.create({
      data: { userId: dee.id, courseId: course.id, status: "IN_PROGRESS" },
    });
    expect(await completeCourse(progress.id, dee.id, course.id)).toBe(true);
    await settle();
    const completion = await prisma.courseCompletion.findFirstOrThrow({
      where: { userId: dee.id },
    });
    expect(completion).toMatchObject({
      officerRole: "Club Secretary",
      additionalOfficerRoles: ["Club Treasurer"],
    });
  });

  test("club status: one trained person fills two of seven roles", async () => {
    const { round, course, dee } = await club();
    await createCompletion(dee, course, new Date());

    const { rows } = await loadClubStatus({ round, clubNumbers: ["2001"], includeListed: false });
    const [row] = rows;
    expect(row.trainedCount).toBe(2);
    const status = (name: string) => row.roles.find((role) => role.role === name)?.status;
    expect(status("Club Secretary")).toBe("trained");
    expect(status("Club Treasurer")).toBe("trained");
    expect(status("Club President")).toBe("registered");
  });

  test("outstanding for both roles, but reminded once", async () => {
    const { round, pat, dee } = await club();
    const director = await createUser({ name: "Ada Director" });
    await prisma.leaderScope.create({
      data: { userId: director.id, level: "AREA", district: "74", division: "D", area: "01" },
    });
    await prisma.user.updateMany({
      where: { clubNumber: "2001" },
      data: { division: "D", area: "01" },
    });
    testState.clubList = async () => [];

    const view = await loadLeaderView(director.id);
    const row = view?.rows?.find((item) => item.clubNumber === "2001");
    expect(row?.roles.find((role) => role.role === "Club Treasurer")?.outstanding).toEqual([
      { userId: dee.id, name: "Dee Double", role: "Club Treasurer", status: "registered" },
    ]);

    const { sendClubReminder } = await import("@/lib/club-reminders");
    const result = await sendClubReminder({
      clubNumber: "2001",
      round,
      sender: { id: director.id },
      origin: "https://tli.example.test",
    });
    expect(result).toMatchObject({ ok: true, sent: 2 });
    expect(testState.sentEmails.map((email) => email.to).sort()).toEqual([dee.email, pat.email]);
    const deeEmail = testState.sentEmails.find((email) => email.to === dee.email);
    expect(deeEmail?.text).toContain("Club Secretary and Club Treasurer");
  });

  test("My club opens for an additional club officer role", async () => {
    await club();
    const leader = await createUser({
      name: "Lee Leader",
      clubNumber: "2001",
      officerRole: "Area Director",
      additionalOfficerRoles: ["Sergeant at Arms"],
    });
    expect(await loadCanViewClub(leader.id)).toBe(true);
    const result = await loadMyClub(leader.id);
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    const sergeant = result.view.roles.find((role) => role.role === "Sergeant at Arms");
    expect(sergeant?.people).toEqual([{ name: "Lee L.", you: true }]);
  });
});

describe("lists and reports", () => {
  test("the users filter and the progress report match additional roles", async () => {
    const { dee, course } = await club();
    await prisma.courseProgress.create({
      data: { userId: dee.id, courseId: course.id, status: "IN_PROGRESS" },
    });

    const { users } = await listUsersForAdmin(
      parseUserListQuery({ officerRole: "Club Treasurer" }),
    );
    expect(users.map((user) => user.name)).toEqual(["Dee Double"]);

    const rows = await getReportRows({ officerRole: "Club Treasurer" }, { limit: 10 });
    expect(rows.map((row) => [row.name, row.officerRole])).toEqual([
      ["Dee Double", "Club Secretary + Club Treasurer"],
    ]);
  });

  test("courses for any of the learner's roles are recommended", async () => {
    const { dee } = await club();
    const forTreasurers = await createCourse({
      title: "Treasurer basics",
      targetRoles: ["Club Treasurer"],
    });
    await createCourse({ title: "President basics", targetRoles: ["Club President"] });

    const courses = await getLearnerCourses(dee.id);
    expect(courses.officerRole).toBe("Club Secretary + Club Treasurer");
    expect(courses.recommended.map((item) => item.course.id)).toContain(forTreasurers.id);
    expect(courses.recommended.map((item) => item.course.title)).not.toContain("President basics");
  });

  test("an uploaded video's file size is used for its data estimate", async () => {
    const name = `${"a".repeat(32)}.mp4`;
    await prisma.upload.create({
      data: {
        storedName: name,
        originalName: "lesson.mp4",
        contentType: "video/mp4",
        sizeBytes: 48_000_000,
      },
    });
    const course = await createCourse({
      lessons: [{ videoUrl: `/uploads/${name}`, durationSeconds: 600 }, {}],
    });
    const bytes = await loadVideoFileBytes(course.lessons);
    expect(bytes).toEqual({ [course.lessons[0].id]: 48_000_000 });
  });
});
