import { describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";
import { POST as remind } from "@/app/api/admin/clubs/reminders/route";
import { GET as getClubs } from "@/app/api/admin/clubs/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import { CLUB_REMINDER_INTERVAL_DAYS } from "@/lib/club-reminders";
import type { ClubStatusRow } from "@/lib/club-status";
import type { ListedClub } from "@/lib/clubs";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  jsonRequest,
  prisma,
  request,
  signIn,
  testState,
} from "./helpers";

const CLUB = "1234";

async function setUp() {
  const round = await prisma.trainingRound.create({
    data: { name: "Current round", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
  });
  const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
  const officer = (data: Partial<User> & { name: string; officerRole: string }) =>
    createUser({
      clubNumber: CLUB,
      clubName: "Speakers Corner",
      district: "74",
      division: "A",
      area: "01",
      ...data,
    });
  const president = await officer({ name: "Pat President", officerRole: "Club President" });
  await createCompletion(president, course, new Date());
  const secretary = await officer({ name: "Sam Secretary", officerRole: "Club Secretary" });
  await prisma.courseProgress.create({
    data: { userId: secretary.id, courseId: course.id, status: "IN_PROGRESS" },
  });
  const treasurer = await officer({ name: "Tia Treasurer", officerRole: "Club Treasurer" });
  const optedOut = await officer({
    name: "Opal Optout",
    officerRole: "Sergeant at Arms",
    emailReminders: false,
  });
  return { round, course, president, secretary, treasurer, optedOut };
}

async function report(query = "") {
  const response = await getClubs(request(`/api/admin/clubs${query}`));
  return { status: response.status, body: await response.json() };
}

async function sendReminder(body: Record<string, unknown>) {
  const response = await remind(jsonRequest("/api/admin/clubs/reminders", body));
  return { status: response.status, body: await response.json() };
}

function roleStatus(club: ClubStatusRow, role: string) {
  return club.roles.find((item) => item.role === role)?.status;
}

const listedQuiet: ListedClub = {
  clubNumber: "777",
  clubName: "Quiet Club",
  district: "74",
  division: "B",
  area: "02",
  status: "Active",
  officersTrained: { round1: 2, round2: 1 },
  fiscalYear: null,
  asOf: "2026-11-25",
};

describe("GET /api/admin/clubs", () => {
  test("refuses a learner", async () => {
    const learner = await createUser();
    signIn(learner);
    expect((await report()).status).toBe(403);
  });

  test("gives each role a status and works without the reports API", async () => {
    await setUp();
    signIn(await createAdmin());

    const { status, body } = await report();

    expect(status).toBe(200);
    expect(body.official).toMatchObject({ state: "unavailable", asOf: null });
    expect(body.clubs).toHaveLength(1);
    const club = body.clubs[0] as ClubStatusRow;
    expect(club.clubNumber).toBe(CLUB);
    expect(club.trainedCount).toBe(1);
    expect(club.needed).toBe(3);
    expect(roleStatus(club, "Club President")).toBe("trained");
    expect(roleStatus(club, "Club Secretary")).toBe("in_progress");
    expect(roleStatus(club, "Club Treasurer")).toBe("registered");
    expect(roleStatus(club, "Sergeant at Arms")).toBe("registered");
    expect(roleStatus(club, "Vice President Education")).toBe("not_registered");
  });

  test("lists the district's clubs with nobody trained, at-risk first, with Toastmasters' count", async () => {
    await setUp();
    const scopes: unknown[] = [];
    testState.clubList = async (scope) => {
      scopes.push(scope);
      return [listedQuiet];
    };
    signIn(await createAdmin());

    const { body } = await report();

    expect(scopes).toEqual([{ district: "74" }]);
    expect(body.official).toMatchObject({ state: "ok", asOf: "2026-11-25" });
    expect(body.clubs.map((club: ClubStatusRow) => club.clubNumber)).toEqual(["777", CLUB]);
    expect(body.clubs[0]).toMatchObject({
      trainedCount: 0,
      listed: true,
      officialAsOf: "2026-11-25",
      // Nothing on TLI, so Toastmasters' count decides how many more are needed (8.2).
      goalSource: "toastmasters",
    });
    expect(body.clubs[0].needed).toBe(4 - body.clubs[0].officialTrained);
    // Not in the listing, so Toastmasters has no count or date for it.
    expect(body.clubs[1]).toMatchObject({ officialTrained: null, officialAsOf: null });
    expect(body.summary).toMatchObject({ clubs: 2, clubsAtRisk: 2, clubsWithNoneTrained: 1 });

    const filtered = await report("?division=B");
    expect(filtered.body.clubs.map((club: ClubStatusRow) => club.clubNumber)).toEqual(["777"]);
  });

  test("exports the new columns as CSV", async () => {
    await setUp();
    signIn(await createAdmin());
    const response = await getClubs(request("/api/admin/clubs?format=csv"));
    const text = await response.text();
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(text).toContain('"Club Secretary status"');
    expect(text).toContain('"In progress"');
    expect(text).toContain('"Needs"');
  });
});

describe("POST /api/admin/clubs/reminders", () => {
  test("refuses a learner and bad input", async () => {
    const { round } = await setUp();
    signIn(await createUser());
    expect((await sendReminder({ clubNumber: CLUB, roundId: round.id })).status).toBe(403);
    signIn(await createAdmin());
    expect((await sendReminder({ clubNumber: CLUB })).status).toBe(400);
    expect((await sendReminder({ clubNumber: CLUB, roundId: "nope" })).status).toBe(404);
    expect(await prisma.clubReminder.count()).toBe(0);
  });

  test("emails outstanding officers only, skipping the trained and opted out, and records it", async () => {
    const { round, secretary, treasurer } = await setUp();
    const admin = await createAdmin({ name: "Ann Admin" });
    signIn(admin);

    const { status, body } = await sendReminder({ clubNumber: CLUB, roundId: round.id });

    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, sent: 2, failed: 0, optedOut: 1 });
    expect(testState.sentEmails.map((email) => email.to).sort()).toEqual(
      [secretary.email, treasurer.email].sort(),
    );
    const [email] = testState.sentEmails;
    expect(email.subject).toContain("needs 3 more");
    expect(email.text).toContain("/unsubscribe?token=");
    expect(email.headers?.["List-Unsubscribe"]).toContain("/unsubscribe?token=");

    const reminders = await prisma.clubReminder.findMany();
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      clubNumber: CLUB,
      roundId: round.id,
      sentById: admin.id,
      sentByName: "Ann Admin",
      recipients: 2,
    });

    const audit = await prisma.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0].action).toBe(AUDIT_ACTIONS.clubReminder);
    expect(audit[0].actorId).toBe(admin.id);
    expect(audit[0].summary).toContain("Reminded 2 officers of Speakers Corner (#1234)");
    // Counts only: nobody's name or address in the log.
    expect(audit[0].summary).not.toContain("Sam");
  });

  test("allows one reminder per club per round every few days", async () => {
    const { round } = await setUp();
    signIn(await createAdmin({ name: "Ann Admin" }));

    expect((await sendReminder({ clubNumber: CLUB, roundId: round.id })).status).toBe(200);
    const again = await sendReminder({ clubNumber: CLUB, roundId: round.id });
    expect(again.status).toBe(429);
    expect(again.body.reason).toBe("rate_limited");
    expect(again.body.error).toContain("Ann Admin");
    expect(testState.sentEmails).toHaveLength(2);

    // Once the interval has passed it may be sent again.
    await prisma.clubReminder.updateMany({
      data: {
        createdAt: new Date(Date.now() - CLUB_REMINDER_INTERVAL_DAYS * 24 * 60 * 60 * 1000 - 1000),
      },
    });
    expect((await sendReminder({ clubNumber: CLUB, roundId: round.id })).status).toBe(200);
    expect(await prisma.clubReminder.count()).toBe(2);
  });

  test("two clicks at once send only one reminder", async () => {
    const { round } = await setUp();
    signIn(await createAdmin());
    const results = await Promise.all([
      sendReminder({ clubNumber: CLUB, roundId: round.id }),
      sendReminder({ clubNumber: CLUB, roundId: round.id }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 429]);
    expect(await prisma.clubReminder.count()).toBe(1);
  });

  test("refuses when nobody is left to email, and outside the open round", async () => {
    const { round } = await setUp();
    signIn(await createAdmin());

    const empty = await sendReminder({ clubNumber: "4321", roundId: round.id });
    expect(empty.status).toBe(409);
    expect(empty.body.reason).toBe("no_recipients");

    const past = await prisma.trainingRound.create({
      data: { name: "Old round", startsOn: dayFromToday(-100), endsOn: dayFromToday(-60) },
    });
    const closed = await sendReminder({ clubNumber: CLUB, roundId: past.id });
    expect(closed.status).toBe(409);
    expect(closed.body.reason).toBe("round_not_open");
    expect(testState.sentEmails).toHaveLength(0);
    expect(await prisma.clubReminder.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
