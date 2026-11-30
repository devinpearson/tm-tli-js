import { describe, expect, test } from "bun:test";

import { buildClubStatus, type ClubOfficer } from "./club-status";
import type { ListedClub } from "./clubs";
import {
  areaDirectorCell,
  areaSummaryCsv,
  areaSummaryText,
  buildAreaSummary,
  latestFollowUps,
  visitDueText,
  visitsCell,
} from "./council-summary";
import type { RosterPosition } from "./leader-roster";
import type { ReportCompletion } from "./training-rounds";

const round = { endsOn: new Date("2027-02-28T00:00:00Z") };

function listed(clubNumber: string, area: string): ListedClub {
  return {
    clubNumber,
    clubName: `Club ${clubNumber}`,
    district: "74",
    division: "C",
    area,
    status: "Active",
    officersTrained: { round1: 0, round2: 0 },
    fiscalYear: null,
  };
}

function officer(clubNumber: string, area: string): ClubOfficer {
  return {
    userId: `o-${clubNumber}`,
    name: "Olu Officer",
    clubNumber,
    clubName: `Club ${clubNumber}`,
    district: "74",
    division: "C",
    area,
    officerRole: "Club President",
    startedOfficerTraining: false,
  };
}

function completion(
  clubNumber: string,
  area: string,
  role: string,
  userId: string,
): ReportCompletion {
  return {
    userId,
    name: `Trained ${userId}`,
    memberNumber: userId,
    clubNumber,
    clubName: `Club ${clubNumber}`,
    district: "74",
    division: "C",
    area,
    officerRole: role,
    completedAt: new Date("2026-11-28T10:00:00Z"),
  } as ReportCompletion;
}

function director(area: string, name: string | null, status: RosterPosition["status"]) {
  return {
    kind: "AREA" as const,
    division: "C",
    area,
    holders: name
      ? [{ userId: name, name, status: "trained" as const, via: "scope" as const }]
      : [],
    status,
  };
}

/** C01: 4 clubs, nobody on TLI at 3; C02: 5 clubs, 1001 at the goal, 1002 has an officer. */
function rows() {
  const roles = ["Club President", "Club Secretary", "Club Treasurer", "Sergeant at Arms"];
  return buildClubStatus({
    completions: roles.map((role, index) => completion("1001", "02", role, `t${index}`)),
    officers: [officer("1002", "02"), officer("2001", "01")],
    listedClubs: [
      ...["2001", "2002", "2003", "2004"].map((n) => listed(n, "01")),
      ...["1001", "1002", "1003", "1004", "1005"].map((n) => listed(n, "02")),
    ],
    round,
  });
}

describe("council summary (9.3)", () => {
  const summary = buildAreaSummary({
    areaKeys: ["C01", "C02"],
    rows: rows(),
    visits: new Map([
      ["1001", { visitedOn: "14 Oct 2026" }],
      ["1002", { visitedOn: "25 Nov 2026" }],
    ]),
    areaDirectors: [
      director("01", "Thabo Mokoena", "not_started"),
      director("02", "Ayesha Khan", "trained"),
    ],
    followUps: new Map([
      ["1002", new Date("2026-11-26T09:00:00Z")],
      ["1001", new Date("2026-10-14T09:00:00Z")],
    ]),
  });

  test("one row per area, with its Area Director, goal, empty clubs, visits and follow-up", () => {
    expect(summary.rows).toEqual([
      {
        key: "C01",
        areaDirector: "Thabo Mokoena",
        areaDirectorStatus: "not_started",
        clubs: 4,
        atGoal: 0,
        noOfficers: 3,
        visited: 0,
        visitsNeeded: 3,
        lastFollowUp: null,
      },
      {
        key: "C02",
        areaDirector: "Ayesha Khan",
        areaDirectorStatus: "trained",
        clubs: 5,
        atGoal: 1,
        noOfficers: 3,
        visited: 2,
        visitsNeeded: 4,
        lastFollowUp: new Date("2026-11-26T09:00:00Z"),
      },
    ]);
    expect(summary.total).toMatchObject({
      areaDirector: "1 of 2 trained",
      clubs: 9,
      atGoal: 1,
      noOfficers: 6,
      visited: 2,
      visitsNeeded: 7,
    });
  });

  test("cells read as council expects", () => {
    expect(visitsCell(summary.rows[1])).toBe("2 of 5 (40%, 4 needed)");
    expect(visitsCell({ visited: 4, clubs: 5, visitsNeeded: 4 })).toBe("4 of 5 (80%, enough)");
    expect(areaDirectorCell(summary.rows[0])).toBe("Thabo Mokoena (not started)");
    expect(areaDirectorCell({ areaDirector: null, areaDirectorStatus: "not_on_tli" })).toBe(
      "Nobody on TLI",
    );
    expect(areaDirectorCell({ areaDirector: null, areaDirectorStatus: null })).toBe("–");
  });

  test("copy text is tab-separated with a title; the CSV has the same columns", () => {
    const text = areaSummaryText(summary, "Division C · Round 2", "UTC").split("\n");
    expect(text[0]).toBe("Division C · Round 2");
    expect(text[1].split("\t")).toEqual([
      "Area",
      "Area Director",
      "Clubs",
      "At goal 9",
      "No officers on TLI",
      "Visited",
      "Last follow-up",
    ]);
    expect(text[3]).toBe(
      "Area C02\tAyesha Khan (trained)\t5\t1\t3\t2 of 5 (40%, 4 needed)\t26 Nov",
    );
    expect(text.at(-1)?.startsWith("Total\t1 of 2 trained\t9\t1\t6")).toBe(true);
    const csv = areaSummaryCsv(summary, {
      roundName: "Round 2",
      visitRoundName: "V",
      timeZone: "UTC",
    });
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(csv).toContain('"Round 2","V","Area C01","Thabo Mokoena (not started)","4"');
  });

  test("without the roster, the Area Director column is blank, not 'Nobody'", () => {
    const blind = buildAreaSummary({
      areaKeys: ["C01"],
      rows: rows(),
      visits: new Map(),
      areaDirectors: null,
      followUps: new Map(),
    });
    expect(blind.rows[0].areaDirectorStatus).toBeNull();
    expect(areaDirectorCell(blind.rows[0])).toBe("–");
  });

  test("latest follow-up per club from its history", () => {
    const latest = latestFollowUps(
      new Map([["1001", [{ at: "2026-11-01T00:00:00.000Z" }, { at: "2026-11-20T00:00:00.000Z" }]]]),
    );
    expect(latest.get("1001")).toEqual(new Date("2026-11-20T00:00:00.000Z"));
    const visit = latestFollowUps(
      new Map([
        ["1002", [{ at: "2026-11-28T10:00:00.000Z", happenedAt: "2026-10-14T00:00:00.000Z" }]],
      ]),
    );
    expect(visit.get("1002")).toEqual(new Date("2026-10-14T00:00:00.000Z"));
  });

  test("visit reports' due date while the visit round is open", () => {
    const visitRound = { startsOn: "2026-07-01", endsOn: "2026-11-30" };
    expect(visitDueText(visitRound, "2026-11-28")).toBe("Reports due 30 November · 3 days left");
    expect(visitDueText(visitRound, "2026-11-30")).toBe("Reports due 30 November · last day today");
    expect(visitDueText(visitRound, "2026-12-02")).toBe("Reports were due 30 November");
    expect(visitDueText(visitRound, "2026-06-15")).toBeNull();
  });
});
