import { describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";
import { GET as reconciliation } from "@/app/api/admin/clubs/reconciliation/route";
import { POST as remind } from "@/app/api/admin/clubs/reminders/route";
import { GET as getClubs } from "@/app/api/admin/clubs/route";
import { DELETE as deleteRound } from "@/app/api/admin/rounds/[id]/route";
import { POST as importAttendance } from "@/app/api/admin/training-credits/attendance/route";
import { DELETE as revokeCredit } from "@/app/api/admin/users/[id]/training-credits/[creditId]/route";
import { POST as grantCredit } from "@/app/api/admin/users/[id]/training-credits/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import type { ClubStatusRow } from "@/lib/club-status";
import type { ListedClub } from "@/lib/clubs";
import { loadLeaderView } from "@/lib/leader-scopes";
import { formatAsOf } from "@/lib/official-count";
import { dateKey } from "@/lib/training-rounds";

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

const CLUB = "1234";

async function setUp() {
  const admin = await createAdmin({ name: "Ann Admin" });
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
  const secretary = await officer({
    name: "Sam Secretary",
    officerRole: "Club Secretary",
    memberNumber: "PN-01234567",
  });
  const treasurer = await officer({
    name: "Tia Treasurer",
    officerRole: "Club Treasurer",
    email: "tia@example.test",
  });
  return { admin, round, course, president, secretary, treasurer };
}

async function grant(userId: string, body: Record<string, unknown>) {
  const response = await grantCredit(
    jsonRequest(`/api/admin/users/${userId}/training-credits`, body),
    routeParams({ id: userId }),
  );
  return { status: response.status, body: await response.json() };
}

async function attendance(body: Record<string, unknown>) {
  const response = await importAttendance(
    jsonRequest("/api/admin/training-credits/attendance", body),
  );
  return { status: response.status, body: await response.json() };
}

async function clubRow(): Promise<ClubStatusRow> {
  const response = await getClubs(request("/api/admin/clubs"));
  const body = await response.json();
  return body.clubs.find((club: ClubStatusRow) => club.clubNumber === CLUB);
}

function role(club: ClubStatusRow, name: string) {
  const found = club.roles.find((item) => item.role === name);
  if (!found) throw new Error(`no role ${name}`);
  return found;
}

describe("manual training credits", () => {
  test("a credit counts as trained, in person, and takes them off the reminder list", async () => {
    const { admin, round, secretary, treasurer } = await setUp();
    signIn(admin);

    const before = await clubRow();
    expect(before.trainedCount).toBe(1);
    expect(role(before, "Club Secretary").status).toBe("registered");

    const { status, body } = await grant(secretary.id, {
      roundId: round.id,
      clubNumber: "01234",
      officerRole: "Club Secretary",
      reason: "Attended TLI Durban",
    });
    expect(status).toBe(201);
    expect(body.clubNumber).toBe(CLUB);

    const stored = await prisma.trainingCredit.findFirstOrThrow({
      where: { userId: secretary.id },
    });
    expect(stored).toMatchObject({
      source: "MANUAL",
      name: "Sam Secretary",
      memberNumber: "PN-01234567",
      clubName: "Speakers Corner",
      district: "74",
      officerRole: "Club Secretary",
      createdById: admin.id,
    });
    expect(stored.createdByName).toContain("Ann Admin");

    const after = await clubRow();
    expect(after.trainedCount).toBe(2);
    const secretaryRole = role(after, "Club Secretary");
    expect(secretaryRole.status).toBe("trained");
    expect(secretaryRole.trained[0].inPerson).toEqual(["Attended TLI Durban"]);
    expect(secretaryRole.outstanding).toEqual([]);

    // The reminder goes to the treasurer only.
    const response = await remind(
      jsonRequest("/api/admin/clubs/reminders", { clubNumber: CLUB, roundId: round.id }),
    );
    expect(response.status).toBe(200);
    expect(testState.sentEmails.map((email) => email.to)).toEqual([treasurer.email]);

    const csv = await (await getClubs(request("/api/admin/clubs?format=csv"))).text();
    expect(csv).toContain("Sam Secretary #PN-01234567 [in person]");
    expect(csv).toContain("Trained (in person)");

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.trainingCreditGrant },
    });
    expect(audit.targetUserId).toBe(secretary.id);
    expect(audit.summary).toContain("Attended TLI Durban");
    expect(audit.summary).toContain("Club Secretary");
  });

  test("one per person per round; removing it is audited and they're outstanding again", async () => {
    const { admin, round, secretary } = await setUp();
    signIn(admin);
    const input = {
      roundId: round.id,
      clubNumber: CLUB,
      officerRole: "Club Secretary",
      reason: "Attended TLI Durban",
    };
    const first = await grant(secretary.id, input);
    expect(first.status).toBe(201);
    expect((await grant(secretary.id, input)).status).toBe(409);
    expect(await prisma.trainingCredit.count()).toBe(1);

    const response = await revokeCredit(
      request(`/api/admin/users/${secretary.id}/training-credits/${first.body.id}`, {
        method: "DELETE",
      }),
      routeParams({ id: secretary.id, creditId: first.body.id }),
    );
    expect(response.status).toBe(200);
    expect(await prisma.trainingCredit.count()).toBe(0);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.trainingCreditRevoke },
    });
    expect(audit.summary).toContain("Removed");
    expect(audit.summary).toContain("Attended TLI Durban");
    expect(role(await clubRow(), "Club Secretary").outstanding).toHaveLength(1);
  });

  test("checks the role, reason and date, and refuses non-admins", async () => {
    const { admin, round, secretary } = await setUp();
    const input = {
      roundId: round.id,
      clubNumber: CLUB,
      officerRole: "Club Secretary",
      reason: "Attended TLI Durban",
    };
    signIn(secretary);
    expect((await grant(secretary.id, input)).status).toBe(403);
    expect((await attendance({ roundId: round.id, reason: "TLI", text: "1" })).status).toBe(403);
    expect((await reconciliation(request("/api/admin/clubs/reconciliation"))).status).toBe(403);

    signIn(admin);
    expect((await grant(secretary.id, { ...input, officerRole: "Area Director" })).status).toBe(
      400,
    );
    expect((await grant(secretary.id, { ...input, reason: " " })).status).toBe(400);
    expect(
      (
        await grant(secretary.id, {
          ...input,
          trainedOn: dayFromToday(30).toISOString().slice(0, 10),
        })
      ).status,
    ).toBe(400);
    expect((await grant(secretary.id, { ...input, roundId: "missing" })).status).toBe(404);
    expect(await prisma.trainingCredit.count()).toBe(0);
  });

  test("a round with credits can't be deleted", async () => {
    const { admin, round, secretary } = await setUp();
    signIn(admin);
    await grant(secretary.id, {
      roundId: round.id,
      clubNumber: CLUB,
      officerRole: "Club Secretary",
      reason: "Attended TLI Durban",
    });
    const response = await deleteRound(
      request(`/api/admin/rounds/${round.id}`, { method: "DELETE" }),
      routeParams({ id: round.id }),
    );
    expect(response.status).toBe(409);
    expect(await prisma.trainingRound.count()).toBe(1);
  });

  test("the leader view counts credits too", async () => {
    const { admin, round, secretary } = await setUp();
    signIn(admin);
    await grant(secretary.id, {
      roundId: round.id,
      clubNumber: CLUB,
      officerRole: "Club Secretary",
      reason: "Attended TLI Durban",
    });
    const leader = await createUser({ name: "Lee Leader" });
    await prisma.leaderScope.create({
      data: { userId: leader.id, level: "AREA", district: "74", division: "A", area: "01" },
    });
    const view = await loadLeaderView(leader.id);
    if (!view?.round) throw new Error("expected a round");
    const club = view.rows.find((row) => row.clubNumber === CLUB);
    expect(club?.trainedCount).toBe(2);
    expect(club && role(club, "Club Secretary").status).toBe("trained");
  });
});

describe("attendance lists", () => {
  test("previews matches without saving, then credits them in one transaction", async () => {
    const { admin, round, president, secretary, treasurer } = await setUp();
    const noRole = await createUser({
      name: "Nia Norole",
      memberNumber: "PN-555",
      clubNumber: CLUB,
    });
    await prisma.trainingCredit.create({
      data: {
        userId: president.id,
        roundId: round.id,
        reason: "Earlier event",
        name: president.name,
        memberNumber: president.memberNumber,
        clubNumber: CLUB,
        officerRole: "Club President",
        createdByName: "Someone",
      },
    });
    signIn(admin);

    const text = [
      "Name;Member number;Email",
      "Sam;01234567;",
      `Tia;;TIA@example.test`,
      `Pat;${president.memberNumber};`,
      "Nia;PN-555;",
      "Stranger;PN-999;stranger@example.test",
      "Sam again;PN-1234567;",
      "No id;;",
    ].join("\n");
    const input = { roundId: round.id, reason: "Attended TLI Durban", text };

    const preview = await attendance(input);
    expect(preview.status).toBe(200);
    expect(preview.body.toCredit.map((item: { userId: string }) => item.userId).sort()).toEqual(
      [secretary.id, treasurer.id].sort(),
    );
    expect(preview.body.alreadyCredited.map((item: { userId: string }) => item.userId)).toEqual([
      president.id,
    ]);
    expect(preview.body.notCreditable).toMatchObject([
      { userId: noRole.id, problem: "No officer role on their profile" },
    ]);
    expect(preview.body.unmatched).toEqual([
      { line: 6, memberNumber: "PN-999", email: "stranger@example.test", name: "Stranger" },
    ]);
    expect(preview.body.invalid).toEqual([{ line: 8, text: "No id" }]);
    expect(preview.body.duplicates).toBe(1);
    expect(await prisma.trainingCredit.count()).toBe(1);

    const confirmed = await attendance({ ...input, confirm: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.credited).toBe(2);
    const credits = await prisma.trainingCredit.findMany({
      where: { source: "ATTENDANCE_LIST" },
      orderBy: { name: "asc" },
    });
    expect(credits.map((credit) => [credit.name, credit.officerRole, credit.clubNumber])).toEqual([
      ["Sam Secretary", "Club Secretary", CLUB],
      ["Tia Treasurer", "Club Treasurer", CLUB],
    ]);
    const audits = await prisma.auditLog.findMany({
      where: { action: AUDIT_ACTIONS.trainingCreditImport },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].summary).toContain("Credited 2 officers");
    expect(audits[0].summary).toContain("1 not registered on TLI");
    expect(audits[0].summary).not.toContain("Stranger");

    // Confirming again credits nobody new and writes no audit entry.
    const again = await attendance({ ...input, confirm: true });
    expect(again.body.credited).toBe(0);
    expect(again.body.alreadyCredited).toHaveLength(3);
    expect(
      await prisma.auditLog.count({ where: { action: AUDIT_ACTIONS.trainingCreditImport } }),
    ).toBe(1);
    expect((await clubRow()).trainedCount).toBe(3);
  });

  test("refuses a list without identifiers, too long, or without a reason", async () => {
    const { admin, round } = await setUp();
    signIn(admin);
    expect((await attendance({ roundId: round.id, reason: "TLI", text: "Name\nAnn" })).status).toBe(
      400,
    );
    expect(
      (await attendance({ roundId: round.id, reason: "TLI", text: "1".repeat(200_001) })).status,
    ).toBe(400);
    expect((await attendance({ roundId: round.id, reason: "", text: "PN-1" })).status).toBe(400);
    expect((await attendance({ roundId: "missing", reason: "TLI", text: "PN-1" })).status).toBe(
      404,
    );
  });
});

describe("GET /api/admin/clubs/reconciliation", () => {
  const listed = (overrides: Partial<ListedClub>): ListedClub => ({
    clubNumber: CLUB,
    clubName: "Speakers Corner",
    district: "74",
    division: "A",
    area: "01",
    status: "Active",
    officersTrained: { round1: 1, round2: 1 },
    fiscalYear: null,
    ...overrides,
  });

  test("compares TLI's online and in-person counts with Toastmasters', per club and per person", async () => {
    const { admin, round, secretary } = await setUp();
    signIn(admin);
    await grant(secretary.id, {
      roundId: round.id,
      clubNumber: CLUB,
      officerRole: "Club Secretary",
      reason: "Attended TLI Durban",
    });
    // Toastmasters' figures are from three days ago: both of 1234's roles were trained since.
    const asOf = dateKey(dayFromToday(-3));
    testState.clubList = async () => [
      listed({ asOf }),
      listed({
        clubNumber: "777",
        clubName: "Quiet Club",
        officersTrained: { round1: 2, round2: 2 },
        asOf,
      }),
    ];

    const response = await reconciliation(
      request(`/api/admin/clubs/reconciliation?round=${round.id}&district=74`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("content-disposition")).toContain("tli-reconciliation");
    const csv = await response.text();
    expect(csv).toContain(
      '"Club number","Club name","District","Division","Area","TLI trained online","TLI trained in person","TLI total","Toastmasters count","Toastmasters as of","Difference","Status","Reason"',
    );
    expect(csv).toContain(
      `"1234","Speakers Corner","74","A","01","1","1","2","1","${asOf}","1","TLI higher — tell Toastmasters","Trained on TLI after Toastmasters' last update (${formatAsOf(asOf)})"`,
    );
    expect(csv).toContain('"777","Quiet Club","74","A","01"');
    expect(csv).toContain(
      `"0","0","0","2","${asOf}","2","Toastmasters higher","Trained elsewhere (in person or before TLI) — credit them on TLI"`,
    );

    const people = await (
      await reconciliation(request(`/api/admin/clubs/reconciliation?round=${round.id}&view=people`))
    ).text();
    expect(people).toContain('"Club President"');
    expect(people).toContain('"Pat President","Online"');
    expect(people).toContain('"Club Secretary","PN-01234567","Sam Secretary","In person"');
    expect(people).toContain('"Attended TLI Durban"');
    expect(people).not.toContain("Tia Treasurer");
  });
});
