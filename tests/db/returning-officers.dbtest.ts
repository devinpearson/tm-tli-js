import { describe, expect, test } from "bun:test";

import { GET as previewOwnClub, POST as remindOwnClub } from "@/app/api/club/reminders/route";
import { POST as leaderRemind } from "@/app/api/leader/clubs/reminders/route";
import { POST as confirmRole } from "@/app/api/profile/confirm-role/route";
import { PATCH as saveProfile } from "@/app/api/profile/route";
import { loadMyClub } from "@/lib/my-club";
import { loadRetakeOffers } from "@/lib/returning-officer";

import {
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

const club = {
  clubNumber: "3888",
  clubName: "Pinelands Club",
  district: "74",
  division: "C",
  area: "02",
};

/**
 * Round 1 ended a while ago and Round 2 is open. Pieter (now VP Education) finished the officer
 * course in Round 1; Thembi (President) finished it this round; Johan (Treasurer) hasn't.
 */
async function setUp() {
  const round1 = await prisma.trainingRound.create({
    data: { name: "Round 1", startsOn: dayFromToday(-180), endsOn: dayFromToday(-90) },
  });
  const round2 = await prisma.trainingRound.create({
    data: { name: "Round 2", startsOn: dayFromToday(-2), endsOn: dayFromToday(80) },
  });
  const course = await createCourse({ title: "Officer Core", officerTraining: true });
  const pieter = await createUser({
    ...club,
    name: "Pieter van der Merwe",
    officerRole: "Vice President Education",
    createdAt: dayFromToday(-200),
  });
  await createCompletion(pieter, course, dayFromToday(-120));
  await prisma.courseProgress.updateMany({
    where: { userId: pieter.id },
    data: { completedAt: dayFromToday(-120), status: "COMPLETED" },
  });
  const thembi = await createUser({ ...club, name: "Thembi Ndaba", officerRole: "Club President" });
  await createCompletion(thembi, course, new Date());
  const johan = await createUser({ ...club, name: "Johan Botha", officerRole: "Club Treasurer" });
  return { round1, round2, course, pieter, thembi, johan };
}

describe("returning officers (backlog 8.1)", () => {
  test("a Round 1 completion is offered again for Round 2", async () => {
    const { pieter, thembi, course } = await setUp();
    const offers = await loadRetakeOffers(pieter.id);
    expect(offers.get(course.id)).toMatchObject({
      roundName: "Round 2",
      earlierRoundName: "Round 1",
    });
    // Thembi finished it this round: nothing to retake.
    expect((await loadRetakeOffers(thembi.id)).size).toBe(0);
  });

  test("My club marks an officer trained last round, not yet this round", async () => {
    const { pieter, round2 } = await setUp();
    const result = await loadMyClub(pieter.id, { round: round2 });
    if (result.state !== "ok") throw new Error(result.state);
    const vpe = result.view.roles.find((role) => role.role === "Vice President Education");
    expect(vpe?.people).toEqual([
      expect.objectContaining({ you: true, trainedLastRound: "Round 1" }),
    ]);
    const treasurer = result.view.roles.find((role) => role.role === "Club Treasurer");
    expect(treasurer?.people[0]?.trainedLastRound).toBeUndefined();
  });

  test("confirming or saving the role records when", async () => {
    const { pieter } = await setUp();
    signIn(pieter);
    expect((await confirmRole()).status).toBe(200);
    const confirmed = await prisma.user.findUniqueOrThrow({ where: { id: pieter.id } });
    expect(confirmed.roleConfirmedAt).not.toBeNull();

    await prisma.user.update({ where: { id: pieter.id }, data: { roleConfirmedAt: null } });
    const saved = await saveProfile(
      jsonRequest(
        "/api/profile",
        { name: "Pieter van der Merwe", officerRole: "Vice President Education" },
        "PATCH",
      ),
    );
    expect(saved.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: pieter.id } });
    expect(after.roleConfirmedAt).not.toBeNull();
  });
});

describe("/api/club/reminders (backlog 8.4)", () => {
  test("the VP Education reminds their own club; the limit is shared with leaders", async () => {
    const { pieter, johan, round2 } = await setUp();
    signIn(pieter);
    const body = { clubNumber: "3888", roundId: round2.id };

    const preview = await previewOwnClub(
      request(`/api/club/reminders?clubNumber=3888&roundId=${round2.id}`),
    );
    expect(preview.status).toBe(200);
    const previewed = await preview.json();
    // Pieter sends it, so it goes to Johan only, not to Pieter himself.
    expect(previewed.messages.map((m: { name: string }) => m.name)).toEqual(["Johan Botha"]);

    const sent = await remindOwnClub(jsonRequest("/api/club/reminders", body));
    expect(sent.status).toBe(200);
    expect(testState.sentEmails.map((email) => email.to)).toEqual([johan.email]);
    expect((await prisma.clubReminder.findFirstOrThrow()).sentById).toBe(pieter.id);

    // An Area Director can't send it again straight away.
    const director = await createUser({
      leaderScopes: { create: { level: "AREA", district: "74", division: "C", area: "02" } },
    });
    signIn(director);
    expect((await leaderRemind(jsonRequest("/api/leader/clubs/reminders", body))).status).toBe(429);
  });

  test("other officers, other clubs and leaders' own clubs are refused", async () => {
    const { johan, pieter, round2 } = await setUp();
    signIn(johan);
    const body = { clubNumber: "3888", roundId: round2.id };
    expect((await remindOwnClub(jsonRequest("/api/club/reminders", body))).status).toBe(403);

    signIn(pieter);
    const other = { clubNumber: "9879", roundId: round2.id };
    expect((await remindOwnClub(jsonRequest("/api/club/reminders", other))).status).toBe(404);
    // Leading zeros are the same club.
    const padded = { clubNumber: "00003888", roundId: round2.id };
    expect(
      (
        await previewOwnClub(
          request(`/api/club/reminders?clubNumber=${padded.clubNumber}&roundId=${round2.id}`),
        )
      ).status,
    ).toBe(200);
    expect(testState.sentEmails).toEqual([]);
  });

  test("My club offers the reminder buttons only to the President and VP Education", async () => {
    const { pieter, johan, round2 } = await setUp();
    const forPieter = await loadMyClub(pieter.id, { round: round2, withReminders: true });
    const forJohan = await loadMyClub(johan.id, { round: round2, withReminders: true });
    if (forPieter.state !== "ok" || forJohan.state !== "ok") throw new Error("expected ok");
    expect(forPieter.reminders).toMatchObject({
      canRemind: true,
      endpoint: "/api/club/reminders",
      // Johan; Pieter isn't counted in his own reminder.
      outstanding: 1,
    });
    expect(forJohan.reminders).toBeNull();
    // The dashboard card doesn't ask for them.
    const card = await loadMyClub(pieter.id, { round: round2 });
    if (card.state !== "ok") throw new Error("expected ok");
    expect(card.reminders).toBeNull();
  });
});
