import { describe, expect, test } from "bun:test";

import { buildClubStatus } from "./club-status";
import type { ListedClub } from "./clubs";
import {
  buildReconciliation,
  RECONCILIATION_HEADERS,
  RECONCILIATION_PEOPLE_HEADERS,
  reconciliationCsv,
  reconciliationPeopleCsv,
  reconciliationStatus,
  summarizeReconciliation,
} from "./reconciliation";
import type { ReportCompletion } from "./training-rounds";

const round = { endsOn: new Date("2026-08-31T00:00:00Z") };

function completion(overrides: Partial<ReportCompletion> = {}): ReportCompletion {
  return {
    userId: "u1",
    name: "Ann Smith",
    memberNumber: "PN-100",
    clubNumber: "1234",
    clubName: "Speakers Corner",
    district: "74",
    division: "A",
    area: "01",
    officerRole: "Club President",
    courseTitle: "Club Officer Essentials",
    completedAt: new Date("2026-07-10T22:30:00Z"),
    ...overrides,
  };
}

function listed(overrides: Partial<ListedClub> = {}): ListedClub {
  return {
    clubNumber: "1234",
    clubName: "Speakers Corner",
    district: "74",
    division: "A",
    area: "01",
    status: "Active",
    officersTrained: { round1: 1, round2: 0 },
    fiscalYear: "2026-2027",
    asOf: "2026-07-20",
    ...overrides,
  };
}

const rows = buildClubStatus({
  completions: [
    completion(),
    completion({
      userId: "u2",
      name: "Bob",
      memberNumber: "PN-200",
      officerRole: "Club Secretary",
      courseTitle: "Trained in person",
      credit: { reason: "TLI Durban" },
    }),
    completion({ userId: "u3", clubNumber: null, name: "Nobody" }),
  ],
  officers: [],
  listedClubs: [
    listed(),
    listed({ clubNumber: "777", clubName: "Quiet", officersTrained: { round1: 3, round2: 0 } }),
    listed({ clubNumber: "888", clubName: "Even", officersTrained: { round1: 0, round2: 0 } }),
    listed({ clubNumber: "999", clubName: "Old", fiscalYear: "2025-2026" }),
  ],
  round,
});

describe("reconciliationStatus", () => {
  test("compares TLI's total with Toastmasters' count", () => {
    expect(reconciliationStatus(2, 2)).toBe("matches");
    expect(reconciliationStatus(3, 1)).toBe("tli_higher");
    expect(reconciliationStatus(1, 3)).toBe("toastmasters_higher");
    expect(reconciliationStatus(1, null)).toBe("unknown");
  });
});

describe("buildReconciliation", () => {
  test("one row per club, split online and in person, with the difference", () => {
    const byClub = new Map(buildReconciliation(rows).map((row) => [row.clubNumber, row]));
    expect(byClub.size).toBe(4);
    expect(byClub.get("1234")).toMatchObject({
      trainedOnline: 1,
      trainedInPerson: 1,
      total: 2,
      official: 1,
      difference: 1,
      status: "tli_higher",
      officialAsOf: "2026-07-20",
      reason: "Not yet reported to Toastmasters",
    });
    expect(byClub.get("777")).toMatchObject({
      total: 0,
      official: 3,
      difference: -3,
      reason: "Trained elsewhere (in person or before TLI) — credit them on TLI",
    });
    expect(byClub.get("888")).toMatchObject({ status: "matches", reason: null });
    expect(byClub.get("999")).toMatchObject({
      official: null,
      officialAsOf: null,
      difference: null,
      status: "unknown",
      reason: null,
    });
    expect(summarizeReconciliation([...byClub.values()])).toEqual({
      clubs: 4,
      matches: 1,
      tliHigher: 1,
      toastmastersHigher: 1,
      unknown: 1,
    });
  });
});

describe("buildReconciliation reasons", () => {
  test("TLI higher because the roles were trained after Toastmasters' report date", () => {
    const lagging = buildClubStatus({
      completions: [completion()],
      officers: [],
      listedClubs: [listed({ asOf: "2026-07-08", officersTrained: { round1: 0, round2: 0 } })],
      round,
    });
    const [row] = buildReconciliation(lagging, {
      now: new Date("2026-07-12T08:00:00Z"),
      timeZone: "Africa/Johannesburg",
    });
    expect(row.reason).toBe("Trained on TLI after Toastmasters' last update (8 Jul)");
  });
});

describe("CSV", () => {
  test("the club sheet", () => {
    const csv = reconciliationCsv(rows, "Round 1");
    const lines = csv.replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines[0]).toBe(RECONCILIATION_HEADERS.map((header) => `"${header}"`).join(","));
    expect(lines).toContain(
      '"Round 1","1234","Speakers Corner","74","A","01","1","1","2","1","2026-07-20","1","TLI higher — tell Toastmasters","Not yet reported to Toastmasters"',
    );
    // The difference has no sign (a leading "-" would be neutralised as text); the status says which way.
    expect(csv).toContain(
      '"Quiet","74","A","01","0","0","0","3","2026-07-20","3","Toastmasters higher","Trained elsewhere',
    );
    expect(csv).toContain('"Old","74","A","01","0","0","0","","","","No Toastmasters count",""');
    expect(csv).not.toContain("Nobody");
  });

  test("the people sheet lists trained club officers with how and when", () => {
    const csv = reconciliationPeopleCsv(rows, "Round 1", "Africa/Johannesburg");
    const lines = csv.replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines[0]).toBe(RECONCILIATION_PEOPLE_HEADERS.map((header) => `"${header}"`).join(","));
    expect(lines).toHaveLength(3);
    // 22:30 UTC on 10 July is 11 July in Johannesburg.
    expect(lines[1]).toBe(
      '"Round 1","1234","Speakers Corner","74","A","01","Club President","PN-100","Ann Smith","Online","2026-07-11","Club Officer Essentials",""',
    );
    expect(lines[2]).toContain('"Club Secretary","PN-200","Bob","In person"');
    expect(lines[2]).toEndWith('"","TLI Durban"');
  });
});
