import { describe, expect, test } from "bun:test";

import {
  buildLeaderTrack,
  coursesForRole,
  type LeaderPerson,
  leaderCourseKey,
  leaderRolesOf,
  leaderTrackCsv,
  summarizeLeaderTrack,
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

const finished = (...pairs: [string, string][]) =>
  new Set(pairs.map(([user, course]) => leaderCourseKey(user, course)));

describe("leaderRolesOf", () => {
  test("district roles from the profile, main and additional", () => {
    expect(
      leaderRolesOf(
        person({
          userId: "a",
          officerRole: "Club President",
          additionalOfficerRoles: ["Area Director"],
        }),
      ),
    ).toEqual(["Area Director"]);
  });

  test("roles from scopes; a district scope is a District leader unless the profile says more", () => {
    expect(
      leaderRolesOf(
        person({
          userId: "b",
          scopes: [{ level: "DIVISION", district: "74", division: "D", area: null }],
        }),
      ),
    ).toEqual(["Division Director"]);
    expect(
      leaderRolesOf(
        person({
          userId: "c",
          scopes: [{ level: "DISTRICT", district: "74", division: null, area: null }],
        }),
      ),
    ).toEqual(["District leader"]);
    expect(
      leaderRolesOf(
        person({
          userId: "d",
          officerRole: "Program Quality Director",
          scopes: [{ level: "DISTRICT", district: "74", division: null, area: null }],
        }),
      ),
    ).toEqual(["Program Quality Director"]);
  });

  test("club officers aren't leaders", () => {
    expect(leaderRolesOf(person({ userId: "e", officerRole: "Club Treasurer" }))).toEqual([]);
  });
});

describe("coursesForRole", () => {
  test("targeted courses; a District leader is measured against the trio's", () => {
    expect(coursesForRole("Area Director", courses).map((c) => c.id)).toEqual(["ad"]);
    expect(coursesForRole("District leader", courses).map((c) => c.id)).toEqual(["trio"]);
    expect(coursesForRole("Club Growth Director", courses).map((c) => c.id)).toEqual(["trio"]);
  });
});

describe("buildLeaderTrack and summarizeLeaderTrack", () => {
  const people = [
    person({ userId: "ann", name: "Ann", officerRole: "Area Director" }),
    person({ userId: "ben", name: "Ben", officerRole: "Area Director" }),
    person({
      userId: "cat",
      name: "Cat",
      officerRole: "Area Director",
      additionalOfficerRoles: ["Division Director"],
    }),
    person({ userId: "dan", name: "Dan", officerRole: "Club Secretary" }),
    person({
      userId: "eve",
      name: "Eve",
      scopes: [{ level: "AREA", district: "74", division: "D", area: "02" }],
    }),
  ];

  test("trained when every course for every leader role is finished", () => {
    const rows = buildLeaderTrack({
      people,
      courses,
      finished: finished(["ann", "ad"], ["cat", "ad"], ["eve", "ad"]),
      started: new Set([leaderCourseKey("ben", "ad")]),
    });
    expect(rows.map((row) => row.name)).toEqual(["Ben", "Cat", "Ann", "Eve"]);
    const byName = new Map(rows.map((row) => [row.name, row]));
    expect(byName.get("Ann")?.status).toBe("trained");
    expect(byName.get("Ben")?.status).toBe("in_progress");
    // Cat finished one of two roles' courses.
    expect(byName.get("Cat")?.status).toBe("in_progress");
    expect(byName.get("Cat")?.roles.map((role) => [role.role, role.status])).toEqual([
      ["Area Director", "trained"],
      ["Division Director", "not_started"],
    ]);
    expect(byName.get("Cat")?.coursesTotal).toBe(2);
    expect(byName.get("Eve")?.scopeLabels).toEqual(["Area D02 Director, District 74"]);
    expect(byName.has("Dan")).toBe(false);

    const summary = summarizeLeaderTrack(rows, courses);
    expect(summary).toMatchObject({
      counted: 4,
      trained: 2,
      percent: 50,
      target: 85,
      meetsTarget: false,
      needed: 2, // ceil(4 × 0.85) = 4
      uncounted: 0,
    });
    expect(summary.byRole).toEqual([
      { role: "Area Director", leaders: 4, trained: 3, percent: 75, courses: 1 },
      { role: "Division Director", leaders: 1, trained: 0, percent: 0, courses: 1 },
    ]);
  });

  test("roles without a targeted course are listed but not counted", () => {
    const rows = buildLeaderTrack({
      people: [person({ userId: "fay", officerRole: "Division Director" })],
      courses: [courses[0]],
      finished: new Set(),
    });
    expect(rows[0].status).toBe("no_courses");
    const summary = summarizeLeaderTrack(rows, [courses[0]]);
    expect(summary).toMatchObject({ counted: 0, percent: null, meetsTarget: false, uncounted: 1 });
    expect(summary.byRole).toEqual([
      { role: "Division Director", leaders: 1, trained: 0, percent: null, courses: 0 },
    ]);
  });

  test("meets the target at 85%, rounding down", () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      person({ userId: `p${index}`, officerRole: "Area Director" }),
    );
    const done = (count: number) =>
      finished(...many.slice(0, count).map((p): [string, string] => [p.userId, "ad"]));
    const at = (count: number) =>
      summarizeLeaderTrack(
        buildLeaderTrack({ people: many, courses, finished: done(count) }),
        courses,
      );
    expect(at(16)).toMatchObject({ percent: 80, meetsTarget: false, needed: 1 });
    expect(at(17)).toMatchObject({ percent: 85, meetsTarget: true, needed: 0 });
  });

  test("CSV lists each leader with roles and what's left", () => {
    const rows = buildLeaderTrack({
      people: people.slice(2, 3),
      courses,
      finished: finished(["cat", "ad"]),
    });
    const csv = leaderTrackCsv(rows);
    expect(csv).toContain('"Leader roles"');
    expect(csv).toContain('"Area Director: Trained; Division Director: Not started"');
    expect(csv).toContain('"Division Director training"');
  });
});
