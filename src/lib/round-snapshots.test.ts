import { describe, expect, test } from "bun:test";

import type { ClubStatusRow, OfficerStatus } from "@/lib/club-status";
import {
  buildRoundSnapshot,
  buildRoundSummary,
  NO_DIVISION_LABEL,
  parseRoundSnapshot,
  ROUND_SNAPSHOT_VERSION,
  roundSnapshotCsv,
  roundSnapshotSummary,
} from "@/lib/round-snapshots";
import { CLUB_OFFICER_ROLES, type TrainedPerson } from "@/lib/training-rounds";

const round = {
  id: "r1",
  name: "Nov–Feb 2027",
  startsOn: new Date("2026-11-01T00:00:00Z"),
  endsOn: new Date("2027-02-28T00:00:00Z"),
};

function person(name: string, inPerson = false): TrainedPerson {
  return {
    userId: name,
    name,
    memberNumber: "PN-1",
    officerRole: null,
    courses: inPerson ? [] : ["Officer Essentials"],
    lastCompletedAt: new Date("2026-11-10T00:00:00Z"),
    inPerson: inPerson ? ["TLI Durban"] : [],
  };
}

/** A club with the first `online` roles trained online and the next `inPerson` in person. */
function club(
  clubNumber: string | null,
  options: {
    name?: string;
    division?: string | null;
    area?: string;
    online?: number;
    inPerson?: number;
  } = {},
): ClubStatusRow {
  const online = options.online ?? 0;
  const inPerson = options.inPerson ?? 0;
  const roles = CLUB_OFFICER_ROLES.map((role, index) => {
    const trained =
      index < online
        ? [person(`${role} ${clubNumber}`)]
        : index < online + inPerson
          ? [person(`${role} ${clubNumber}`, true)]
          : [];
    const status: OfficerStatus = trained.length
      ? "trained"
      : index === 6
        ? "registered"
        : "not_registered";
    const outstanding =
      status === "registered"
        ? [{ userId: "x", name: `Waiting ${clubNumber}`, role, status: "registered" as const }]
        : [];
    return { role, status, trained, outstanding };
  });
  const trainedCount = online + inPerson;
  return {
    clubNumber,
    clubName: options.name ?? (clubNumber ? `Club ${clubNumber}` : null),
    district: "74",
    division: options.division === undefined ? "A" : options.division,
    area: options.area ?? "01",
    clubStatus: "Active",
    roles,
    trainedCount,
    goalCount: trainedCount,
    goalSource: "tli" as const,
    needed: Math.max(0, 4 - trainedCount),
    meetsGoal: clubNumber !== null && trainedCount >= 4,
    officialTrained: null,
    listed: true,
    otherCompletions: [],
  };
}

const rows = [
  club("1", { online: 4 }),
  club("2", { online: 2, inPerson: 3, division: "B" }),
  club("3", { division: "B", name: "Zeta Speakers" }),
  club("4", { division: null, name: "Alpha Speakers" }),
  club(null, { online: 1 }),
];

const takenAt = new Date("2027-03-01T10:00:00Z");

describe("buildRoundSnapshot", () => {
  const data = buildRoundSnapshot({
    round,
    rows,
    official: { state: "ok" },
    takenAt,
    timeZone: "Africa/Johannesburg",
  });

  test("records the round and the headline numbers, leaving out the no-club bucket", () => {
    expect(data.version).toBe(ROUND_SNAPSHOT_VERSION);
    expect(data.round).toEqual({
      id: "r1",
      name: "Nov–Feb 2027",
      startsOn: "2026-11-01",
      endsOn: "2027-02-28",
    });
    expect(data.takenAt).toBe("2027-03-01T10:00:00.000Z");
    expect(data.clubScope).toBe("all");
    expect(data.summary).toEqual({
      clubs: 4,
      clubsMeetingGoal: 2,
      clubsAtRisk: 2,
      clubsWithNoneTrained: 2,
      rolesTrained: { online: 6, inPerson: 3, total: 9 },
    });
    expect(data.rows.map((row) => row.clubNumber)).toEqual(["1", "2", "3", "4"]);
  });

  test("keeps per-role statuses and names", () => {
    const second = data.rows[1];
    expect(second.trainedCount).toBe(5);
    expect(second.inPersonRoles).toBe(3);
    expect(second.roles[2]).toMatchObject({
      status: "trained",
      label: "Trained (in person)",
      trained: [`${CLUB_OFFICER_ROLES[2]} 2`],
    });
    expect(second.roles[6]).toMatchObject({ status: "registered", outstanding: ["Waiting 2"] });
  });

  test("says when only TLI's clubs were counted", () => {
    expect(
      buildRoundSnapshot({
        round,
        rows,
        official: { state: "unavailable" },
        takenAt,
        timeZone: "UTC",
      }).clubScope,
    ).toBe("tli");
  });

  test("parses back after a JSON round trip, and refuses other shapes", () => {
    expect(parseRoundSnapshot(JSON.parse(JSON.stringify(data)))).toEqual(data);
    expect(parseRoundSnapshot(null)).toBeNull();
    expect(parseRoundSnapshot({ ...data, version: 99 })).toBeNull();
    expect(parseRoundSnapshot({ ...data, rows: [{ clubNumber: 3 }] })).toBeNull();
  });

  test("summarises for the audit log", () => {
    expect(roundSnapshotSummary(data)).toBe(
      'Saved the result of round "Nov–Feb 2027": 2 of 4 clubs with 4 or more officers trained, 2 with none (6 roles trained online, 3 in person).',
    );
  });

  test("exports the rows as CSV", () => {
    const csv = roundSnapshotCsv(data);
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('"Club number"');
    expect(lines[0]).toContain(`"${CLUB_OFFICER_ROLES[0]} status"`);
    expect(lines[2]).toContain('"5/7"');
    expect(lines[2]).toContain('"Trained (in person)"');
    expect(lines[2]).toContain('"Waiting 2"');
  });
});

describe("buildRoundSummary", () => {
  const data = buildRoundSnapshot({
    round,
    rows,
    official: { state: "ok" },
    takenAt,
    timeZone: "UTC",
  });
  const summary = buildRoundSummary(data);

  test("counts clubs at the goal per division, no division last", () => {
    expect(summary.divisions).toEqual([
      { division: "A", clubs: 1, meetingGoal: 1 },
      { division: "B", clubs: 2, meetingGoal: 1 },
      { division: NO_DIVISION_LABEL, clubs: 1, meetingGoal: 0 },
    ]);
  });

  test("lists top clubs by roles trained and clubs at zero by division", () => {
    expect(summary.topClubs.map((row) => row.clubNumber)).toEqual(["2", "1"]);
    expect(summary.clubsAtZero.map((row) => row.clubNumber)).toEqual(["3", "4"]);
    expect(buildRoundSummary(data, 1).topClubs).toHaveLength(1);
  });
});
