import { describe, expect, test } from "bun:test";

import {
  areaPositionsFor,
  buildLeaderRoster,
  holdersLabel,
  positionStatus,
  rosterPositions,
  summarizeRoster,
} from "@/lib/leader-roster";
import {
  buildLeaderTrack,
  type LeaderPerson,
  leaderCourseKey,
  type TrackCourse,
} from "@/lib/leader-track";

function person(overrides: Partial<LeaderPerson> & { userId: string }): LeaderPerson {
  return {
    name: overrides.userId,
    email: `${overrides.userId}@example.test`,
    memberNumber: `PN-${overrides.userId}`,
    district: "74",
    division: "D",
    area: "01",
    officerRole: null,
    additionalOfficerRoles: [],
    scopes: [],
    ...overrides,
  };
}

const courses: TrackCourse[] = [
  { id: "ad", title: "Area Director training", targetRoles: ["Area Director"] },
  { id: "dd", title: "Division Director training", targetRoles: ["Division Director"] },
  {
    id: "trio",
    title: "District leadership",
    targetRoles: ["District Director", "Program Quality Director", "Club Growth Director"],
  },
];

// Two divisions: D with areas 01 and 02, E with area 01. Several clubs per area, unpadded or
// lower-case as the listing might give them.
const places = [
  { district: "74", division: "D", area: "01" },
  { district: "74", division: "D", area: "1" },
  { district: "74", division: "d", area: "02" },
  { district: "074", division: "E", area: "01" },
  { district: "74", division: null, area: null },
];

describe("rosterPositions", () => {
  test("the district trio, then each division followed by its areas", () => {
    expect(rosterPositions(places).map((position) => position.label)).toEqual([
      "District Director",
      "Program Quality Director",
      "Club Growth Director",
      "Division D Director",
      "Area D01 Director",
      "Area D02 Director",
      "Division E Director",
      "Area E01 Director",
    ]);
  });

  test("nothing without a district", () => {
    expect(rosterPositions([{ district: null, division: "D", area: "01" }])).toEqual([]);
  });
});

describe("buildLeaderRoster", () => {
  const people = [
    // Area D01 by leader access, trained.
    person({
      userId: "thabo",
      name: "Thabo",
      scopes: [{ level: "AREA", district: "74", division: "D", area: "01" }],
    }),
    // Area D02 from the profile only (no leader access), started.
    person({ userId: "zanele", name: "Zanele", officerRole: "Area Director", area: "02" }),
    // Division D by leader access, not started; their club is in D01, which doesn't make them
    // the D01 Area Director.
    person({
      userId: "rajesh",
      name: "Rajesh",
      officerRole: "Division Director",
      scopes: [{ level: "DIVISION", district: "74", division: "D", area: null }],
    }),
    // Program Quality Director from the profile.
    person({ userId: "lerato", name: "Lerato", officerRole: "Program Quality Director" }),
  ];
  const rows = buildLeaderTrack({
    people,
    courses,
    finished: new Set([leaderCourseKey("thabo", "ad"), leaderCourseKey("lerato", "trio")]),
    started: new Set([leaderCourseKey("zanele", "ad")]),
  });
  const roster = buildLeaderRoster({ places, rows, courses });
  const byLabel = new Map(roster.map((position) => [position.label, position]));

  test("places people by leader access first, then by profile", () => {
    expect(byLabel.get("Area D01 Director")?.holders).toEqual([
      { userId: "thabo", name: "Thabo", status: "trained", via: "scope" },
    ]);
    expect(byLabel.get("Area D02 Director")?.holders).toEqual([
      { userId: "zanele", name: "Zanele", status: "in_progress", via: "profile" },
    ]);
    expect(byLabel.get("Division D Director")?.holders.map((h) => h.userId)).toEqual(["rajesh"]);
    expect(byLabel.get("Program Quality Director")?.status).toBe("trained");
  });

  test("positions nobody holds are Not on TLI", () => {
    expect(byLabel.get("Division E Director")?.status).toBe("not_on_tli");
    expect(byLabel.get("Area E01 Director")?.status).toBe("not_on_tli");
    expect(byLabel.get("District Director")?.status).toBe("not_on_tli");
    expect(holdersLabel(byLabel.get("Area E01 Director") ?? { holders: [] })).toBe("Not on TLI");
  });

  test("the summary counts positions, so leaders not on TLI count against the target", () => {
    const summary = summarizeRoster(roster);
    expect(summary.positions).toBe(8);
    expect(summary.counted).toBe(8);
    expect(summary.trained).toBe(2);
    expect(summary.percent).toBe(25);
    expect(summary.notOnTli).toBe(4);
    // 85% of 8 is 6.8, so 7 trained positions are needed.
    expect(summary.needed).toBe(5);
    expect(summary.meetsTarget).toBe(false);
    expect(summary.byKind).toEqual([
      { kind: "DISTRICT", positions: 3, counted: 3, trained: 1, notOnTli: 2 },
      { kind: "DIVISION", positions: 2, counted: 2, trained: 0, notOnTli: 1 },
      { kind: "AREA", positions: 3, counted: 3, trained: 1, notOnTli: 1 },
    ]);
  });

  test("a Division Director's Area Directors", () => {
    const areas = areaPositionsFor(roster, [
      { level: "DIVISION", district: "74", division: "D", area: null },
    ]);
    expect(areas.map((position) => position.label)).toEqual([
      "Area D01 Director",
      "Area D02 Director",
    ]);
    expect(
      areaPositionsFor(roster, [{ level: "AREA", district: "74", division: "D", area: "01" }]),
    ).toEqual([]);
  });

  test("a role without a course isn't counted", () => {
    const noAreaCourse = courses.filter((course) => course.id !== "ad");
    const summary = summarizeRoster(buildLeaderRoster({ places, rows, courses: noAreaCourse }));
    expect(summary.counted).toBe(5);
  });
});

describe("positionStatus", () => {
  test("the furthest-along holder wins", () => {
    expect(positionStatus([{ status: "not_started" }, { status: "trained" }], true)).toBe(
      "trained",
    );
    expect(positionStatus([{ status: "not_started" }, { status: "in_progress" }], true)).toBe(
      "in_progress",
    );
    expect(positionStatus([], true)).toBe("not_on_tli");
    expect(positionStatus([], false)).toBe("no_courses");
  });
});
