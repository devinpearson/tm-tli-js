import { describe, expect, test } from "bun:test";

import { POST as remindLeaders } from "@/app/api/admin/leaders/reminders/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import type { ListedClub } from "@/lib/clubs";
import { loadLeaderRoster, loadLeaderTrainingFor } from "@/lib/leader-roster";
import { loadLeaderTrack } from "@/lib/leader-track";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  prisma,
  signIn,
  testState,
} from "./helpers";

function listed(clubNumber: string, division: string, area: string): ListedClub {
  return {
    clubNumber,
    clubName: `Club ${clubNumber}`,
    district: "74",
    division,
    area,
    status: "Active",
    officersTrained: { round1: null, round2: null },
    fiscalYear: null,
    asOf: "2026-11-25",
  };
}

/**
 * District 74 lists Division D (areas 01, 02) and Division E (area 01). On TLI: Thabo (Area D01,
 * leader access, trained), Zanele (Area D02 from her profile, not started), Rajesh (Division D,
 * leader access, not started) and a learner with no leader role.
 */
async function setUp() {
  testState.clubList = async () => [
    listed("1001", "D", "01"),
    listed("1002", "D", "02"),
    listed("1003", "E", "01"),
  ];
  const areaCourse = await createCourse({
    title: "Area Director basics",
    targetRoles: ["Area Director"],
  });
  await createCourse({ title: "Division Director basics", targetRoles: ["Division Director"] });
  const place = { district: "74", division: "D", area: "01" };
  const thabo = await createUser({
    name: "Thabo Nkosi",
    ...place,
    leaderScopes: { create: { level: "AREA", district: "74", division: "D", area: "01" } },
  });
  await createCompletion(thabo, areaCourse, new Date());
  const zanele = await createUser({
    name: "Zanele Mthembu",
    ...place,
    area: "02",
    officerRole: "Area Director",
  });
  const rajesh = await createUser({
    name: "Rajesh Pillay",
    ...place,
    leaderScopes: { create: { level: "DIVISION", district: "74", division: "D" } },
  });
  await createUser({ name: "Lee Learner", ...place, officerRole: "Club President" });
  return { thabo, zanele, rajesh };
}

describe("the leader roster", () => {
  test("counts every listed position, with leaders not on TLI as untrained", async () => {
    await setUp();
    const { rows, courses } = await loadLeaderTrack();
    const roster = await loadLeaderRoster(rows, courses);
    if (roster.state !== "ok") throw new Error(`roster ${roster.state}`);
    const status = Object.fromEntries(roster.positions.map((p) => [p.label, p.status]));
    expect(status).toEqual({
      // No course targets the district trio yet, so they aren't counted.
      "District Director": "no_courses",
      "Program Quality Director": "no_courses",
      "Club Growth Director": "no_courses",
      "Division D Director": "not_started",
      "Area D01 Director": "trained",
      "Area D02 Director": "not_started",
      "Division E Director": "not_on_tli",
      "Area E01 Director": "not_on_tli",
    });
    expect(roster.summary).toMatchObject({ counted: 5, trained: 1, percent: 20, notOnTli: 2 });
  });

  test("without the reports API it says so", async () => {
    await setUp();
    testState.clubList = async () => {
      throw new Error("down");
    };
    const { rows, courses } = await loadLeaderTrack();
    expect((await loadLeaderRoster(rows, courses)).state).toBe("unavailable");
  });

  test("a Division Director sees their own training and their Area Directors'", async () => {
    const { rajesh, thabo } = await setUp();
    const training = await loadLeaderTrainingFor(rajesh.id, [
      { level: "DIVISION", district: "74", division: "D", area: null },
    ]);
    expect(training.own?.status).toBe("not_started");
    expect(training.left.map((course) => course.title)).toEqual(["Division Director basics"]);
    expect(training.left[0].slug).toBeTruthy();
    if (training.areaDirectors?.state !== "ok") throw new Error("no area directors");
    expect(
      training.areaDirectors.positions.map((p) => [
        p.label,
        p.holders.map((h) => h.name),
        p.status,
      ]),
    ).toEqual([
      ["Area D01 Director", ["Thabo Nkosi"], "trained"],
      ["Area D02 Director", ["Zanele Mthembu"], "not_started"],
    ]);

    const area = await loadLeaderTrainingFor(thabo.id, [
      { level: "AREA", district: "74", division: "D", area: "01" },
    ]);
    expect(area.own?.status).toBe("trained");
    expect(area.left).toEqual([]);
    expect(area.areaDirectors).toBeNull();
  });
});

describe("POST /api/admin/leaders/reminders", () => {
  test("admins only", async () => {
    await setUp();
    const learner = await createUser();
    signIn(learner);
    expect((await remindLeaders()).status).toBe(403);
  });

  test("emails leaders who haven't finished, once every few days", async () => {
    const { zanele, rajesh } = await setUp();
    await prisma.user.update({ where: { id: zanele.id }, data: { emailReminders: false } });
    const admin = await createAdmin({ name: "Lerato Admin" });
    signIn(admin);

    const response = await remindLeaders();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      sent: 1,
      failed: 0,
      recentlyReminded: 0,
      optedOut: 1,
    });
    expect(testState.sentEmails.map((email) => email.to)).toEqual([rajesh.email]);
    const [email] = testState.sentEmails;
    expect(email.subject).toBe("One course left in your Division Director training");
    expect(email.text).toContain("Division Director basics");
    expect(email.text).toContain("Lerato Admin sent this reminder");

    const reminders = await prisma.leaderReminder.findMany();
    expect(reminders.map((r) => [r.userId, r.sentById, r.sentByName])).toEqual([
      [rajesh.id, admin.id, "Lerato Admin"],
    ]);
    const audit = await prisma.auditLog.findFirst({
      where: { action: AUDIT_ACTIONS.leaderReminder },
    });
    expect(audit?.summary).toBe(
      "Reminded 1 district leader to finish their leader training. 1 skipped (reminders off).",
    );

    // Again straight away: Rajesh was just reminded and Zanele has reminders off.
    testState.sentEmails = [];
    const again = await remindLeaders();
    expect(again.status).toBe(409);
    expect((await again.json()).error).toContain("reminded in the last 3 days");
    expect(testState.sentEmails).toEqual([]);
  });
});
