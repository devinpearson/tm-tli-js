import { describe, expect, test } from "bun:test";
import { buildClubStatus } from "./club-status";
import type { ListedClub } from "./clubs";
import {
  clubsReportHref,
  daysIntoRound,
  isRoundEarly,
  isRoundEndingSoon,
  nextUpcomingRound,
  ROUND_EARLY_DAYS,
  ROUND_ENDING_SOON_DAYS,
  roundAgeText,
  summarizeRoundOverview,
} from "./round-overview";
import { CLUB_OFFICER_ROLES, type ReportCompletion } from "./training-rounds";

const round = { endsOn: new Date("2027-02-28T00:00:00Z") };

let userCount = 0;
function trained(
  clubNumber: string,
  roles: number,
  overrides: Partial<ReportCompletion> = {},
): ReportCompletion[] {
  return CLUB_OFFICER_ROLES.slice(0, roles).map((role) => {
    userCount += 1;
    return {
      userId: `u${userCount}`,
      name: `Person ${userCount}`,
      memberNumber: String(userCount),
      clubNumber,
      clubName: `Club ${clubNumber}`,
      district: "74",
      division: "A",
      area: "01",
      officerRole: role,
      courseTitle: "Officer Essentials",
      completedAt: new Date("2026-12-01T10:00:00Z"),
      ...overrides,
    };
  });
}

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
  };
}

function rows(completions: ReportCompletion[], listedClubs: ListedClub[] = []) {
  return buildClubStatus({ completions, officers: [], listedClubs, round });
}

describe("isRoundEndingSoon", () => {
  test("is true within the window, counting the last day", () => {
    expect(isRoundEndingSoon(1)).toBe(true);
    expect(isRoundEndingSoon(ROUND_ENDING_SOON_DAYS)).toBe(true);
    expect(isRoundEndingSoon(ROUND_ENDING_SOON_DAYS + 1)).toBe(false);
  });
});

describe("early in a round (8.8)", () => {
  const round = { startsOn: new Date("2026-11-27T00:00:00Z") };

  test("counts whole days since the first day, in the district's time zone", () => {
    expect(daysIntoRound(round, new Date("2026-11-27T08:00:00Z"))).toBe(0);
    expect(daysIntoRound(round, new Date("2026-11-28T08:00:00Z"))).toBe(1);
    // 23:30 UTC on the 27th is already the 28th in Johannesburg.
    expect(daysIntoRound(round, new Date("2026-11-27T23:30:00Z"), "Africa/Johannesburg")).toBe(1);
    expect(daysIntoRound(round, new Date("2026-11-20T08:00:00Z"))).toBe(0);
  });

  test("the first two weeks are early, and say how long the round has run", () => {
    expect(isRoundEarly(1)).toBe(true);
    expect(isRoundEarly(ROUND_EARLY_DAYS - 1)).toBe(true);
    expect(isRoundEarly(ROUND_EARLY_DAYS)).toBe(false);
    expect(roundAgeText("Round 2", 0)).toBe("Round 2 started today");
    expect(roundAgeText("Round 2", 1)).toBe("Round 2 started yesterday");
    expect(roundAgeText("Round 2", 5)).toBe("Round 2 started 5 days ago");
  });
});

describe("nextUpcomingRound", () => {
  const make = (id: string, startsOn: string, endsOn: string) => ({
    id,
    name: id,
    startsOn: new Date(`${startsOn}T00:00:00Z`),
    endsOn: new Date(`${endsOn}T00:00:00Z`),
  });
  const rounds = [
    make("later", "2027-06-01", "2027-08-31"),
    make("next", "2026-12-15", "2027-02-28"),
    make("past", "2026-06-01", "2026-08-31"),
  ];

  test("picks the earliest round starting after today", () => {
    expect(nextUpcomingRound(rounds, new Date("2026-11-27T12:00:00Z"))?.id).toBe("next");
  });

  test("ignores a round that starts today", () => {
    expect(nextUpcomingRound(rounds, new Date("2026-12-15T12:00:00Z"))?.id).toBe("later");
  });

  test("is null when nothing is upcoming", () => {
    expect(nextUpcomingRound(rounds, new Date("2027-09-01T12:00:00Z"))).toBeNull();
  });
});

describe("closestToGoal in the overview", () => {
  test("lists clubs below the goal closest first, those with someone on TLI before the rest", () => {
    const all = rows(
      [...trained("1", 4), ...trained("2", 1), ...trained("3", 3), ...trained("", 2)],
      [listed("9", "Quiet Club")],
    );
    const summary = summarizeRoundOverview(all, { state: "ok" }, 3);
    expect(summary.closestToGoal.map((row) => row.clubNumber)).toEqual(["3", "2", "9"]);
    expect(summarizeRoundOverview(all, { state: "ok" }, 2).closestToGoal).toHaveLength(2);
  });
});

describe("clubsReportHref", () => {
  test("filters to the club's area within its division and district", () => {
    expect(clubsReportHref({ district: "74", division: "A", area: "01" }, "r1")).toBe(
      "/admin/clubs?round=r1&district=74&division=A&area=01",
    );
  });

  test("stops at the first missing level", () => {
    expect(clubsReportHref({ district: "74", division: null, area: "01" })).toBe(
      "/admin/clubs?district=74",
    );
    expect(clubsReportHref({ district: null, division: "A", area: "01" })).toBe("/admin/clubs");
  });
});

describe("summarizeRoundOverview", () => {
  test("counts clubs, roles trained by method and the clubs closest to the goal", () => {
    const all = rows(
      [
        ...trained("1", 4),
        ...trained("2", 2, { credit: { reason: "TLI Durban" } }),
        ...trained("", 3),
      ],
      [listed("9", "Quiet Club")],
    );
    const summary = summarizeRoundOverview(all, { state: "ok" });
    expect(summary).toMatchObject({
      clubs: 3,
      clubScope: "all",
      clubsMeetingGoal: 1,
      clubsAtRisk: 2,
      clubsWithNoneTrained: 1,
      roleSlots: 21,
    });
    expect(summary.rolesTrained).toEqual({ online: 4, inPerson: 2, total: 6 });
    expect(summary.closestToGoal.map((row) => row.clubNumber)).toEqual(["2", "9"]);
  });

  test("says the count is of clubs on TLI when the reports API didn't answer", () => {
    expect(summarizeRoundOverview([], { state: "unavailable" }).clubScope).toBe("tli");
    expect(summarizeRoundOverview([], { state: "none" })).toMatchObject({
      clubs: 0,
      clubScope: "tli",
      roleSlots: 0,
      closestToGoal: [],
    });
  });
});
