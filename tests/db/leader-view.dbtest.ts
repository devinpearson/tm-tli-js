import { describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";
import { POST as remind } from "@/app/api/leader/clubs/reminders/route";
import { GET as exportClubs } from "@/app/api/leader/clubs/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import { visitRoundFor } from "@/lib/club-visits";
import type { ListedClub } from "@/lib/clubs";
import { loadLeaderView } from "@/lib/leader-scopes";
import { localDateKey } from "@/lib/training-rounds";

import {
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  jsonRequest,
  prisma,
  request,
  signIn,
  signOut,
  testState,
} from "./helpers";

function listed(clubNumber: string, clubName: string, division: string, area: string): ListedClub {
  return {
    clubNumber,
    clubName,
    district: "74",
    division,
    area,
    status: "Active",
    officersTrained: { round1: 1, round2: 2 },
    fiscalYear: null,
    asOf: "2026-11-25",
  };
}

/**
 * District 74: clubs 1001 (D01), 1002 (D02), 1003 (E01) with registered officers, and 1004 (D01)
 * listed by the reports API with nobody on TLI. 1002's officer has an out-of-date profile that
 * says area 01; the reports API's listing (D02) wins.
 */
async function setUp() {
  const round = await prisma.trainingRound.create({
    data: { name: "Current round", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
  });
  const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
  const officer = (clubNumber: string, division: string, area: string, data: Partial<User>) =>
    createUser({ clubNumber, district: "74", division, area, ...data });

  const president = await officer("1001", "D", "01", {
    name: "Pat President",
    officerRole: "Club President",
  });
  await createCompletion(president, course, new Date());
  const secretary = await officer("1001", "D", "01", {
    name: "Sam Secretary",
    officerRole: "Club Secretary",
  });
  const stale = await officer("1002", "D", "01", {
    name: "Tia Treasurer",
    officerRole: "Club Treasurer",
  });
  await officer("1003", "E", "01", { name: "Eve Elsewhere", officerRole: "Club President" });

  const scopesAsked: unknown[] = [];
  testState.clubList = async (scope) => {
    scopesAsked.push(scope);
    return [
      listed("1001", "Alpha Speakers", "D", "01"),
      listed("1002", "Bravo Speakers", "D", "02"),
      listed("1003", "Echo Speakers", "E", "01"),
      listed("1004", "Quiet Club", "D", "01"),
    ];
  };
  return { round, president, secretary, stale, scopesAsked };
}

async function leader(level: "AREA" | "DIVISION", data: Partial<User> = {}) {
  const user = await createUser({ name: "Lee Leader", ...data });
  await prisma.leaderScope.create({
    data: {
      userId: user.id,
      level,
      district: "74",
      division: "D",
      area: level === "AREA" ? "01" : null,
    },
  });
  return user;
}

async function csv(query = "") {
  const response = await exportClubs(request(`/api/leader/clubs${query}`));
  return { status: response.status, text: await response.text() };
}

async function sendReminder(body: Record<string, unknown>) {
  const response = await remind(jsonRequest("/api/leader/clubs/reminders", body));
  return { status: response.status, body: await response.json() };
}

function clubNumbers(rows: { clubNumber: string | null }[]) {
  return rows.map((row) => row.clubNumber).sort();
}

describe("leader view", () => {
  test("an Area Director sees only their area's clubs, including clubs nobody registered", async () => {
    const { scopesAsked } = await setUp();
    const director = await leader("AREA");

    const view = await loadLeaderView(director.id);
    expect(view?.round).not.toBeNull();
    if (!view?.round) throw new Error("expected a round");
    expect(scopesAsked).toEqual([{ district: "74" }]);
    expect(clubNumbers(view.rows)).toEqual(["1001", "1004"]);
    // Toastmasters counts 2 at both, higher than TLI's, so both need 2 more (8.2).
    const club1001 = view.rows.find((row) => row.clubNumber === "1001");
    expect(club1001).toMatchObject({
      trainedCount: 1,
      goalCount: 2,
      goalSource: "toastmasters",
      needed: 2,
      officialTrained: 2,
      officialAsOf: "2026-11-25",
    });
    expect(view.rows.find((row) => row.clubNumber === "1004")).toMatchObject({
      trainedCount: 0,
      needed: 2,
    });
    expect(view.official).toMatchObject({ state: "ok", asOf: "2026-11-25" });
    expect(view.areas.map((item) => item.key)).toEqual(["D01"]);

    signIn(director);
    const { status, text } = await csv();
    expect(status).toBe(200);
    expect(text).toContain("Alpha Speakers");
    expect(text).toContain("Quiet Club");
    expect(text).not.toContain("Bravo Speakers");
    expect(text).not.toContain("Echo Speakers");
    // Names, not member numbers or email addresses.
    expect(text).toContain("Pat President");
    expect(text).not.toContain("#PN-");
    expect(text).not.toContain("@example.test");
  });

  test("a Division Director sees their division by area and can filter to one", async () => {
    await setUp();
    const director = await leader("DIVISION");

    const view = await loadLeaderView(director.id);
    if (!view?.round) throw new Error("expected a round");
    expect(clubNumbers(view.rows)).toEqual(["1001", "1002", "1004"]);
    expect(view.areas).toEqual([
      expect.objectContaining({ key: "D01", clubs: 2, clubsMeetingGoal: 0, officersTrained: 1 }),
      expect.objectContaining({ key: "D02", clubs: 1, clubsMeetingGoal: 0 }),
    ]);

    const filtered = await loadLeaderView(director.id, { area: "d02" });
    if (!filtered?.round) throw new Error("expected a round");
    expect(filtered.areaFilter).toBe("D02");
    expect(clubNumbers(filtered.visible)).toEqual(["1002"]);

    // An area outside the division is ignored, not shown.
    const outside = await loadLeaderView(director.id, { area: "E01" });
    if (!outside?.round) throw new Error("expected a round");
    expect(outside.areaFilter).toBe("");
    expect(clubNumbers(outside.visible)).toEqual(["1001", "1002", "1004"]);

    signIn(director);
    const { text } = await csv("?area=D02");
    expect(text).toContain("Bravo Speakers");
    expect(text).not.toContain("Alpha Speakers");
  });

  test("someone without leader access is refused", async () => {
    const { round } = await setUp();
    const learner = await createUser();

    expect(await loadLeaderView(learner.id)).toBeNull();
    signIn(learner);
    expect((await csv()).status).toBe(403);
    expect((await sendReminder({ clubNumber: "1001", roundId: round.id })).status).toBe(403);
    signOut();
    expect((await csv()).status).toBe(401);
    expect(testState.sentEmails).toHaveLength(0);
  });

  test("an admin without a scope has no leader view either", async () => {
    await setUp();
    const admin = await createUser({ role: "ADMIN" });
    expect(await loadLeaderView(admin.id)).toBeNull();
  });
});

describe("POST /api/leader/clubs/reminders", () => {
  test("refuses a club outside the scope, whatever the officers' profiles say", async () => {
    const { round } = await setUp();
    signIn(await leader("AREA"));

    for (const clubNumber of ["1002", "1003", "9999"]) {
      const result = await sendReminder({ clubNumber, roundId: round.id });
      expect(result.status).toBe(404);
    }
    expect(testState.sentEmails).toHaveLength(0);
    expect(await prisma.clubReminder.count()).toBe(0);
  });

  test("reminds a club in scope, records who sent it, and is rate-limited", async () => {
    const { round, secretary } = await setUp();
    const director = await leader("AREA", { name: "Ada Director" });
    signIn(director);

    const first = await sendReminder({ clubNumber: "0001001", roundId: round.id });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ ok: true, sent: 1 });
    expect(testState.sentEmails.map((email) => email.to)).toEqual([secretary.email]);
    expect(testState.sentEmails[0].text).toContain("Ada Director");

    const reminder = await prisma.clubReminder.findFirstOrThrow();
    expect(reminder).toMatchObject({ clubNumber: "1001", sentById: director.id });
    const audit = await prisma.auditLog.findFirstOrThrow();
    expect(audit).toMatchObject({ action: AUDIT_ACTIONS.clubReminder, actorId: director.id });

    const again = await sendReminder({ clubNumber: "1001", roundId: round.id });
    expect(again.status).toBe(429);
    expect(again.body.reason).toBe("rate_limited");
    expect(testState.sentEmails).toHaveLength(1);
  });

  test("a Division Director can remind any club in the division", async () => {
    const { round, stale } = await setUp();
    signIn(await leader("DIVISION"));
    const result = await sendReminder({ clubNumber: "1002", roundId: round.id });
    expect(result.status).toBe(200);
    expect(testState.sentEmails.map((email) => email.to)).toEqual([stale.email]);
  });

  test("refuses bad input and a missing round", async () => {
    await setUp();
    signIn(await leader("AREA"));
    expect((await sendReminder({ clubNumber: "1001" })).status).toBe(400);
    expect((await sendReminder({ clubNumber: "1001", roundId: "nope" })).status).toBe(404);
  });
});

describe("leader CSV and last round (9.4, 9.5)", () => {
  test("areas read D01, visits are listed, and last round's training is noted", async () => {
    const { secretary } = await setUp();
    const previous = await prisma.trainingRound.create({
      data: { name: "Previous round", startsOn: dayFromToday(-120), endsOn: dayFromToday(-30) },
    });
    const course = await prisma.course.findFirstOrThrow({ where: { officerTraining: true } });
    await prisma.courseCompletion.create({
      data: {
        userId: secretary.id,
        courseId: course.id,
        courseTitle: course.title,
        completedAt: new Date(previous.startsOn.getTime() + 5 * 86_400_000),
        certificateCode: "TLI-PRVR-AAAA",
        name: secretary.name,
        memberNumber: secretary.memberNumber,
        clubNumber: "1001",
        officerRole: "Club Secretary",
      },
    });
    const director = await leader("AREA");
    await prisma.clubVisit.create({
      data: {
        clubNumber: "1001",
        visitedOn: new Date(`${localDateKey(new Date(), "UTC")}T00:00:00Z`),
        reportSent: true,
        authorId: director.id,
        authorName: "Lee Leader",
      },
    });
    signIn(director);

    const { status, text } = await csv();
    expect(status).toBe(200);
    const [header, ...lines] = text.replace(/^﻿/, "").trim().split("\r\n");
    expect(header.split(",").slice(-2)).toEqual(['"Visited on"', '"Visit report sent"']);
    const alpha = lines.find((line) => line.includes('"1001"')) ?? "";
    expect(alpha).toContain('"D01"');
    expect(alpha).toContain(
      "Sam Secretary (Club Secretary, registered, not started, trained in Previous round, not yet this round)",
    );
    // Today is in a visit round except in June.
    if (visitRoundFor(localDateKey(new Date(), "UTC"))) expect(alpha.endsWith('"Yes"')).toBe(true);
  });
});

describe("council summary CSV (9.3)", () => {
  test("a Division Director downloads one row per area and a total", async () => {
    await setUp();
    signIn(await leader("DIVISION"));
    const { status, text } = await csv("?view=areas");
    expect(status).toBe(200);
    const lines = text.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(
      '"Round","Visit round","Area","Area Director","Clubs","At goal 9","No officers on TLI","Visited","Last follow-up"',
    );
    expect(lines.map((line) => line.split(",")[2])).toEqual([
      '"Area"',
      '"Area D01"',
      '"Area D02"',
      '"Total"',
    ]);
    // D01: Alpha (an officer trained, one outstanding) and Quiet Club (nobody on TLI).
    expect(lines[1]).toContain('"2","0","1"');
  });
});
