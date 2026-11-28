import { describe, expect, test } from "bun:test";

import {
  canChangeClubVisit,
  clubVisitAuditSummary,
  clubVisitInputSchema,
  clubVisitStatuses,
  summarizeVisits,
  visitDateProblem,
  visitEntryText,
  visitRoundFor,
  visitRoundForTrainingRound,
  visitSummaryText,
  visitsNeeded,
} from "./club-visits";

const day = (key: string) => new Date(`${key}T00:00:00Z`);

describe("visitRoundFor", () => {
  test("July to November is the first round, December to May the second", () => {
    expect(visitRoundFor("2026-07-01")).toMatchObject({
      key: "2026-27-first",
      which: "first",
      startsOn: "2026-07-01",
      endsOn: "2026-11-30",
      name: "First-round visits 2026–27",
      dates: "1 Jul–30 Nov 2026",
    });
    expect(visitRoundFor("2026-11-30")?.which).toBe("first");
    expect(visitRoundFor("2026-12-01")).toMatchObject({
      key: "2026-27-second",
      startsOn: "2026-12-01",
      endsOn: "2027-05-31",
      dates: "1 Dec 2026–31 May 2027",
    });
    expect(visitRoundFor("2027-05-31")?.key).toBe("2026-27-second");
  });

  test("June, after the second round's deadline, is in neither", () => {
    expect(visitRoundFor("2027-06-15")).toBeNull();
    expect(visitRoundFor("nonsense")).toBeNull();
  });

  test("a training round maps to the visit round of its last day", () => {
    expect(
      visitRoundForTrainingRound({ startsOn: day("2026-06-01"), endsOn: day("2026-08-31") })?.key,
    ).toBe("2026-27-first");
    expect(
      visitRoundForTrainingRound({ startsOn: day("2026-12-01"), endsOn: day("2027-02-28") })?.key,
    ).toBe("2026-27-second");
    // While it's open, the visit round today is in: Round 2 opens before 1 December.
    const round2 = { startsOn: day("2026-11-27"), endsOn: day("2027-02-28") };
    expect(visitRoundForTrainingRound(round2, "2026-11-28")?.key).toBe("2026-27-first");
    expect(visitRoundForTrainingRound(round2, "2026-12-02")?.key).toBe("2026-27-second");
    expect(visitRoundForTrainingRound(round2, "2027-04-01")?.key).toBe("2026-27-second");
    // Ending in June: the round it started in.
    expect(
      visitRoundForTrainingRound({ startsOn: day("2027-05-01"), endsOn: day("2027-06-30") })?.key,
    ).toBe("2026-27-second");
  });
});

describe("visits needed for Distinguished Area", () => {
  test("75% of the area's clubs, rounded up", () => {
    expect(visitsNeeded(5)).toBe(4);
    expect(visitsNeeded(4)).toBe(3);
    expect(visitsNeeded(6)).toBe(5);
    expect(visitsNeeded(0)).toBe(0);
  });
});

describe("clubVisitStatuses and summarizeVisits", () => {
  const round = visitRoundFor("2026-09-01");
  if (!round) throw new Error("expected a round");
  const visits = [
    { clubNumber: "1001", visitedOn: day("2026-09-10"), reportSent: false },
    { clubNumber: "1001", visitedOn: day("2026-10-02"), reportSent: true },
    { clubNumber: "1002", visitedOn: day("2026-11-12"), reportSent: false },
    // The last round's visit doesn't count for this one.
    { clubNumber: "1003", visitedOn: day("2026-05-20"), reportSent: true },
    { clubNumber: "0001004", visitedOn: day("2026-08-01"), reportSent: false },
  ];

  test("the latest visit per club, and whether any report went in", () => {
    const statuses = clubVisitStatuses(visits, round);
    expect(statuses.get("1001")).toEqual({ visitedOn: "2 Oct 2026", reportSent: true, visits: 2 });
    expect(statuses.get("1002")).toEqual({
      visitedOn: "12 Nov 2026",
      reportSent: false,
      visits: 1,
    });
    expect(statuses.has("1003")).toBe(false);
    expect(statuses.has("1004")).toBe(true);
  });

  test("Ayesha's area: 2 of 5 visited, 4 needed", () => {
    const statuses = clubVisitStatuses(visits.slice(0, 3), round);
    const summary = summarizeVisits(["1001", "1002", "1003", "1004", "1005"], statuses);
    expect(summary).toEqual({ clubs: 5, visited: 2, reported: 1, needed: 4 });
    expect(visitSummaryText(summary)).toBe(
      "Visits: 2 of 5 this round, 4 needed for Distinguished Area",
    );
    expect(visitSummaryText({ clubs: 4, visited: 3, reported: 3, needed: 3 })).toBe(
      "Visits: 3 of 4 this round, enough for Distinguished Area",
    );
  });
});

describe("visit entries and permissions", () => {
  test("the history line says whether the report went in", () => {
    expect(visitEntryText({ visitedOn: day("2026-11-12"), reportSent: true })).toBe(
      "Club visit on 12 Nov 2026 · Report sent to Toastmasters",
    );
    expect(visitEntryText({ visitedOn: day("2026-11-12"), reportSent: false })).toBe(
      "Club visit on 12 Nov 2026 · Report not sent yet",
    );
  });

  test("the author or an admin may change a visit", () => {
    expect(canChangeClubVisit({ authorId: "a" }, { id: "a", isAdmin: false })).toBe(true);
    expect(canChangeClubVisit({ authorId: "a" }, { id: "b", isAdmin: false })).toBe(false);
    expect(canChangeClubVisit({ authorId: null }, { id: "b", isAdmin: true })).toBe(true);
    expect(canChangeClubVisit({ authorId: null }, { id: "b", isAdmin: false })).toBe(false);
  });

  test("the audit summary names the club, the day and the start of the note", () => {
    expect(
      clubVisitAuditSummary({
        change: "added",
        club: { clubNumber: "1001", clubName: "Pinelands Club" },
        visit: { visitedOn: day("2026-11-12"), reportSent: true, note: "President new" },
      }),
    ).toBe(
      'Recorded a visit to Pinelands Club (#1001) on 12 Nov 2026 (report sent): "President new"',
    );
    expect(
      clubVisitAuditSummary({
        change: "report",
        club: { clubNumber: "1001" },
        visit: { visitedOn: day("2026-11-12"), reportSent: true, note: null },
      }),
    ).toBe("Marked the 12 Nov 2026 visit to club #1001 as reported to Toastmasters");
  });
});

describe("visit input", () => {
  test("the day can't be in the future, more than a year ago, or not a day", () => {
    expect(visitDateProblem("2026-11-28", "2026-11-28")).toBeNull();
    expect(visitDateProblem("2026-11-29", "2026-11-28")).toBe("The visit can't be in the future.");
    expect(visitDateProblem("2025-09-01", "2026-11-28")).toBe("That's more than a year ago.");
    expect(visitDateProblem("2026-02-30", "2026-11-28")).toBe("Choose the day of the visit.");
  });

  test("notes are cleaned and kept short", () => {
    const parsed = clubVisitInputSchema.parse({
      clubNumber: "1001",
      visitedOn: "2026-11-12",
      note: "  VPE unreachable\u0007  ",
    });
    expect(parsed).toMatchObject({ reportSent: false, note: "VPE unreachable" });
    expect(
      clubVisitInputSchema.safeParse({
        clubNumber: "1",
        visitedOn: "2026-11-12",
        note: "x".repeat(281),
      }).success,
    ).toBe(false);
  });
});
