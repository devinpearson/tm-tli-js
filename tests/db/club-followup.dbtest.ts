import { describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";

import {
  POST as adminAddNote,
  DELETE as adminDeleteNote,
  GET as adminNotes,
} from "@/app/api/admin/clubs/notes/route";
import { GET as adminPreview, POST as adminRemind } from "@/app/api/admin/clubs/reminders/route";
import {
  POST as leaderAddNote,
  DELETE as leaderDeleteNote,
  GET as leaderNotes,
} from "@/app/api/leader/clubs/notes/route";
import { GET as leaderPreview, POST as leaderRemind } from "@/app/api/leader/clubs/reminders/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import { PREVIEW_UNSUBSCRIBE_LINK } from "@/lib/club-reminders";
import type { ListedClub } from "@/lib/clubs";
import { loadMyClub } from "@/lib/my-club";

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

function listed(clubNumber: string, clubName: string, division: string, area: string): ListedClub {
  return {
    clubNumber,
    clubName,
    district: "74",
    division,
    area,
    status: "Active",
    officersTrained: { round1: 0, round2: 0 },
    fiscalYear: null,
  };
}

/**
 * District 74: club 1001 (Alpha Speakers, D01) with a trained President, an outstanding
 * Secretary who is also Treasurer, and a VPE who turned reminder emails off; club 1003 (E01)
 * with an outstanding President. The reports API lists both.
 */
async function setUp() {
  const round = await prisma.trainingRound.create({
    data: { name: "Round 2", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
  });
  const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
  const officer = (clubNumber: string, division: string, data: Partial<User>) =>
    createUser({
      clubNumber,
      clubName: "Alpha Speakers",
      district: "74",
      division,
      area: "01",
      ...data,
    });

  const president = await officer("1001", "D", {
    name: "Pat President",
    officerRole: "Club President",
  });
  await createCompletion(president, course, new Date());
  const secretary = await officer("1001", "D", {
    name: "Nomsa Dlamini",
    officerRole: "Club Secretary",
    additionalOfficerRoles: ["Club Treasurer"],
  });
  await officer("1001", "D", {
    name: "Vee Quiet",
    officerRole: "Vice President Education",
    emailReminders: false,
  });
  await officer("1003", "E", {
    name: "Eve Elsewhere",
    clubName: "Echo Speakers",
    officerRole: "Club President",
  });

  testState.clubList = async () => [
    listed("1001", "Alpha Speakers", "D", "01"),
    listed("1003", "Echo Speakers", "E", "01"),
  ];
  return { round, president, secretary };
}

async function areaDirector(name = "Rajesh Naidoo") {
  const user = await createUser({ name });
  await prisma.leaderScope.create({
    data: { userId: user.id, level: "AREA", district: "74", division: "D", area: "01" },
  });
  return user;
}

async function json(response: Response) {
  return { status: response.status, body: await response.json() };
}

function previewQuery(clubNumber: string, roundId: string) {
  return `?${new URLSearchParams({ clubNumber, roundId }).toString()}`;
}

describe("reminder preview", () => {
  test("matches what's sent, in the sender's name, with names and roles and no emails", async () => {
    const { round, secretary } = await setUp();
    const director = await areaDirector();
    signIn(director);

    const preview = await json(
      await leaderPreview(request(`/api/leader/clubs/reminders${previewQuery("1001", round.id)}`)),
    );
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      ok: true,
      clubNumber: "1001",
      senderName: "Rajesh Naidoo",
      messages: [{ name: "Nomsa Dlamini", roles: ["Club Secretary", "Club Treasurer"] }],
      skipped: [
        { name: "Vee Quiet", roles: ["Vice President Education"], reason: "reminders_off" },
      ],
    });
    expect(JSON.stringify(preview.body)).not.toContain("@example.test");
    expect(testState.sentEmails).toHaveLength(0);
    expect(await prisma.clubReminder.count()).toBe(0);

    const sent = await json(
      await leaderRemind(
        jsonRequest("/api/leader/clubs/reminders", { clubNumber: "1001", roundId: round.id }),
      ),
    );
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({
      sent: 1,
      optedOut: 1,
      recipients: [{ name: "Nomsa Dlamini", roles: ["Club Secretary", "Club Treasurer"] }],
    });
    expect(sent.body.nextAt).toBeString();

    const [email] = testState.sentEmails;
    expect(email.to).toBe(secretary.email);
    expect(email.subject).toBe(preview.body.subject);
    const unsubscribe = email.text.match(/Unsubscribe from reminders: (\S+)/)?.[1] ?? "";
    expect(unsubscribe).toContain("/unsubscribe");
    expect(email.text.replace(unsubscribe, PREVIEW_UNSUBSCRIBE_LINK)).toBe(
      preview.body.messages[0].text,
    );
    expect(email.text).toContain("Rajesh Naidoo sent this reminder");

    // Once sent, the preview is refused like a second send.
    const again = await leaderPreview(
      request(`/api/leader/clubs/reminders${previewQuery("1001", round.id)}`),
    );
    expect(again.status).toBe(429);
  });

  test("leaders out of scope get 404, learners 403, admins may preview any club", async () => {
    const { round } = await setUp();
    signIn(await areaDirector());
    for (const clubNumber of ["1003", "9999"]) {
      const response = await leaderPreview(
        request(`/api/leader/clubs/reminders${previewQuery(clubNumber, round.id)}`),
      );
      expect(response.status).toBe(404);
    }

    signIn(await createUser({ clubNumber: "1001", officerRole: "Club President" }));
    expect(
      (await leaderPreview(request(`/api/leader/clubs/reminders${previewQuery("1001", round.id)}`)))
        .status,
    ).toBe(403);
    expect(
      (await adminPreview(request(`/api/admin/clubs/reminders${previewQuery("1001", round.id)}`)))
        .status,
    ).toBe(403);
    expect(
      (
        await adminRemind(
          jsonRequest("/api/admin/clubs/reminders", { clubNumber: "1001", roundId: round.id }),
        )
      ).status,
    ).toBe(403);

    signIn(await createAdmin({ name: "Lerato Admin" }));
    const preview = await json(
      await adminPreview(request(`/api/admin/clubs/reminders${previewQuery("1003", round.id)}`)),
    );
    expect(preview.status).toBe(200);
    expect(preview.body.senderName).toBe("Lerato Admin");
    expect(preview.body.messages.map((message: { name: string }) => message.name)).toEqual([
      "Eve Elsewhere",
    ]);
    expect((await adminPreview(request(`/api/admin/clubs/reminders?clubNumber=1003`))).status).toBe(
      400,
    );
  });
});

describe("club notes", () => {
  async function addAsLeader(body: Record<string, unknown>) {
    return json(await leaderAddNote(jsonRequest("/api/leader/clubs/notes", body)));
  }

  test("a leader adds notes on their club, sees them with reminders, and deletes their own", async () => {
    const { round } = await setUp();
    const director = await areaDirector();
    signIn(director);

    const added = await addAsLeader({
      clubNumber: "1001",
      roundId: round.id,
      body: "  AD called Tuesday, President away until the 10th  ",
    });
    expect(added.status).toBe(201);
    const note = await prisma.clubNote.findUniqueOrThrow({ where: { id: added.body.id } });
    expect(note).toMatchObject({
      clubNumber: "1001",
      roundId: round.id,
      body: "AD called Tuesday, President away until the 10th",
      authorId: director.id,
      authorName: "Rajesh Naidoo",
    });
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.clubNoteAdd },
    });
    expect(audit.actorId).toBe(director.id);
    expect(audit.summary).toContain("Alpha Speakers (#1001)");

    await leaderRemind(
      jsonRequest("/api/leader/clubs/reminders", { clubNumber: "1001", roundId: round.id }),
    );

    const listed = await json(
      await leaderNotes(request(`/api/leader/clubs/notes${previewQuery("1001", round.id)}`)),
    );
    expect(listed.status).toBe(200);
    expect(
      listed.body.entries.map((entry: { kind: string; text: string; author: string }) => [
        entry.kind,
        entry.text,
        entry.author,
      ]),
    ).toEqual([
      ["reminder", "Reminder email sent to 1 officer", "Rajesh N."],
      ["note", "AD called Tuesday, President away until the 10th", "Rajesh N."],
    ]);
    expect(listed.body.entries[1]).toMatchObject({ roundName: "Round 2", canDelete: true });

    const deleted = await leaderDeleteNote(
      jsonRequest("/api/leader/clubs/notes", { id: note.id }, "DELETE"),
    );
    expect(deleted.status).toBe(200);
    expect(await prisma.clubNote.count()).toBe(0);
    const deleteAudit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.clubNoteDelete },
    });
    expect(deleteAudit).toMatchObject({ actorId: director.id });
    expect(deleteAudit.summary).toStartWith("Deleted a note on Alpha Speakers (#1001)");
  });

  test("refuses long notes, clubs out of scope, learners, and other leaders' deletes", async () => {
    const { round } = await setUp();
    const director = await areaDirector();
    signIn(director);

    expect((await addAsLeader({ clubNumber: "1001", body: "x".repeat(281) })).status).toBe(400);
    expect((await addAsLeader({ clubNumber: "1001", body: "   " })).status).toBe(400);
    expect((await addAsLeader({ clubNumber: "1003", body: "Not mine" })).status).toBe(404);
    expect((await leaderNotes(request(`/api/leader/clubs/notes?clubNumber=1003`))).status).toBe(
      404,
    );
    const mine = await addAsLeader({ clubNumber: "1001", roundId: round.id, body: "Mine" });
    expect(mine.status).toBe(201);

    // Another Area Director of the same area can read it but not delete it.
    signIn(await areaDirector("Ada Other"));
    const seen = await json(await leaderNotes(request(`/api/leader/clubs/notes?clubNumber=1001`)));
    expect(seen.body.entries).toMatchObject([{ text: "Mine", canDelete: false }]);
    const refused = await leaderDeleteNote(
      jsonRequest("/api/leader/clubs/notes", { id: mine.body.id }, "DELETE"),
    );
    expect(refused.status).toBe(403);

    // A Division E Director can't see or delete Division D's notes.
    const elsewhere = await createUser({ name: "Eli Director" });
    await prisma.leaderScope.create({
      data: { userId: elsewhere.id, level: "DIVISION", district: "74", division: "E" },
    });
    signIn(elsewhere);
    expect(
      (
        await leaderDeleteNote(
          jsonRequest("/api/leader/clubs/notes", { id: mine.body.id }, "DELETE"),
        )
      ).status,
    ).toBe(404);
    expect((await leaderNotes(request(`/api/leader/clubs/notes?clubNumber=1001`))).status).toBe(
      404,
    );

    // Learners get nothing from either route.
    signIn(await createUser({ clubNumber: "1001", officerRole: "Club President" }));
    expect((await addAsLeader({ clubNumber: "1001", body: "Hi" })).status).toBe(403);
    expect((await leaderNotes(request(`/api/leader/clubs/notes?clubNumber=1001`))).status).toBe(
      403,
    );
    expect(
      (
        await adminAddNote(
          jsonRequest("/api/admin/clubs/notes", { clubNumber: "1001", body: "Hi" }),
        )
      ).status,
    ).toBe(403);
    expect((await adminNotes(request(`/api/admin/clubs/notes?clubNumber=1001`))).status).toBe(403);

    expect(await prisma.clubNote.count()).toBe(1);
  });

  test("admins add notes on any club and delete anyone's", async () => {
    const { round } = await setUp();
    const director = await areaDirector();
    signIn(director);
    const leaderNote = await addAsLeader({ clubNumber: "1001", roundId: round.id, body: "Called" });

    const admin = await createAdmin({ name: "Lerato Admin" });
    signIn(admin);
    const added = await json(
      await adminAddNote(
        jsonRequest("/api/admin/clubs/notes", {
          clubNumber: "0001003",
          body: "Visited",
          roundId: round.id,
        }),
      ),
    );
    expect(added.status).toBe(201);
    expect(await prisma.clubNote.findUniqueOrThrow({ where: { id: added.body.id } })).toMatchObject(
      { clubNumber: "1003", authorId: admin.id, roundId: round.id },
    );

    const listed = await json(await adminNotes(request(`/api/admin/clubs/notes?clubNumber=1001`)));
    expect(listed.body.entries).toMatchObject([{ text: "Called", canDelete: true }]);

    const deleted = await adminDeleteNote(
      jsonRequest("/api/admin/clubs/notes", { id: leaderNote.body.id }, "DELETE"),
    );
    expect(deleted.status).toBe(200);
    expect(
      (
        await adminDeleteNote(
          jsonRequest("/api/admin/clubs/notes", { id: leaderNote.body.id }, "DELETE"),
        )
      ).status,
    ).toBe(404);
    const audits = await prisma.auditLog.findMany({
      where: { action: { in: [AUDIT_ACTIONS.clubNoteAdd, AUDIT_ACTIONS.clubNoteDelete] } },
    });
    expect(audits.map((entry) => `${entry.action} ${entry.actorId}`).sort()).toEqual(
      [
        `${AUDIT_ACTIONS.clubNoteAdd} ${director.id}`,
        `${AUDIT_ACTIONS.clubNoteAdd} ${admin.id}`,
        `${AUDIT_ACTIONS.clubNoteDelete} ${admin.id}`,
      ].sort(),
    );
  });

  test("My club never includes notes", async () => {
    const { round, secretary } = await setUp();
    signIn(await areaDirector());
    await addAsLeader({ clubNumber: "1001", roundId: round.id, body: "Secret follow-up text" });

    const result = await loadMyClub(secretary.id, { round, origin: "https://tli.example.test" });
    expect(result.state).toBe("ok");
    expect(JSON.stringify(result)).not.toContain("Secret follow-up text");
  });
});
