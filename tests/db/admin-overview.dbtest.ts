import { describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";
import type { ListedClub } from "@/lib/clubs";
import { loadRoundOverview } from "@/lib/round-overview";

import {
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  prisma,
  testState,
} from "./helpers";

const place = { district: "74", division: "A", area: "01" };

function listed(clubNumber: string, clubName: string): ListedClub {
  return {
    clubNumber,
    clubName,
    district: "74",
    division: "B",
    area: "02",
    status: "Active",
    officersTrained: { round1: null, round2: null },
    fiscalYear: null,
    asOf: "2026-11-25",
  };
}

/**
 * Club 1000 has four roles trained (three online, one credited in person); club 2000 has one
 * trained online. Listed club 3000 has nobody on TLI.
 */
async function setUp(endsInDays = 40) {
  const round = await prisma.trainingRound.create({
    data: { name: "Round 2", startsOn: dayFromToday(-10), endsOn: dayFromToday(endsInDays - 1) },
  });
  const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
  const officer = (clubNumber: string, officerRole: string) =>
    createUser({ clubNumber, clubName: `Club ${clubNumber}`, officerRole, ...place });
  const trainOnline = async (user: User) => createCompletion(user, course, new Date());

  for (const role of ["Club President", "Vice President Education", "Club Secretary"]) {
    await trainOnline(await officer("1000", role));
  }
  const treasurer = await officer("1000", "Club Treasurer");
  await prisma.trainingCredit.create({
    data: {
      userId: treasurer.id,
      roundId: round.id,
      reason: "Attended TLI Durban",
      name: treasurer.name,
      memberNumber: treasurer.memberNumber,
      clubNumber: "1000",
      officerRole: "Club Treasurer",
      createdByName: "Admin",
      ...place,
    },
  });
  await trainOnline(await officer("2000", "Club President"));
  await officer("2000", "Club Secretary");
  return round;
}

describe("loadRoundOverview", () => {
  test("counts every listed club, completions and in-person credits", async () => {
    const round = await setUp();
    const scopes: string[] = [];
    testState.clubList = async (scope) => {
      scopes.push(scope.district);
      return [listed("1000", "Club 1000"), listed("3000", "Quiet Club")];
    };

    const overview = await loadRoundOverview();
    if (overview.state !== "open") throw new Error("expected an open round");
    expect(overview.round.id).toBe(round.id);
    expect(overview.daysLeft).toBe(40);
    expect(overview.endingSoon).toBe(false);
    expect(scopes).toEqual(["74"]);
    expect(overview.official).toMatchObject({ state: "ok", asOf: "2026-11-25" });
    expect(overview.summary).toMatchObject({
      clubs: 3,
      clubScope: "all",
      clubsMeetingGoal: 1,
      clubsAtRisk: 2,
      clubsWithNoneTrained: 1,
      rolesTrained: { online: 4, inPerson: 1, total: 5 },
      roleSlots: 21,
    });
    expect(overview.summary.closestToGoal.map((club) => [club.clubNumber, club.needed])).toEqual([
      ["2000", 3],
      ["3000", 4],
    ]);
  });

  test("counts only clubs on TLI when the reports API is unavailable", async () => {
    await setUp(7);
    const overview = await loadRoundOverview();
    if (overview.state !== "open") throw new Error("expected an open round");
    expect(overview.endingSoon).toBe(true);
    expect(overview.official).toMatchObject({ state: "unavailable", asOf: null });
    expect(overview.summary).toMatchObject({
      clubs: 2,
      clubScope: "tli",
      clubsMeetingGoal: 1,
      clubsAtRisk: 1,
    });
  });

  test("says no round is open and names the next one", async () => {
    await prisma.trainingRound.create({
      data: { name: "Past", startsOn: dayFromToday(-100), endsOn: dayFromToday(-50) },
    });
    const next = await prisma.trainingRound.create({
      data: { name: "Next", startsOn: dayFromToday(10), endsOn: dayFromToday(80) },
    });
    await prisma.trainingRound.create({
      data: { name: "Later", startsOn: dayFromToday(100), endsOn: dayFromToday(180) },
    });

    const overview = await loadRoundOverview();
    expect(overview.state).toBe("no_round");
    if (overview.state === "no_round") expect(overview.upcoming?.id).toBe(next.id);
  });

  test("has no upcoming round when none is planned", async () => {
    expect(await loadRoundOverview()).toMatchObject({ state: "no_round", upcoming: null });
  });
});
