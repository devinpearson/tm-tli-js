import { describe, expect, test } from "bun:test";

import {
  clubLabel,
  coursePercentFor,
  EMPTY_USER_QUERY,
  hasUserFilters,
  latestDate,
  NO_OFFICER_ROLE,
  parseUserListQuery,
  placeLabel,
  profileChangeSummary,
  userListOrderBy,
  userListQueryString,
  userListWhere,
} from "@/lib/user-admin";

describe("parseUserListQuery", () => {
  test("defaults for an empty query", () => {
    expect(parseUserListQuery(new URLSearchParams())).toEqual(EMPTY_USER_QUERY);
  });

  test("tidies values and normalises places and club numbers", () => {
    const query = parseUserListQuery({
      q: "  ann   durban ",
      role: "admin",
      officerRole: "Club President",
      district: "074",
      division: "d",
      area: "1",
      club: "009682",
      leader: "1",
      sort: "newest",
      page: "3",
    });
    expect(query).toEqual({
      q: "ann durban",
      role: "ADMIN",
      officerRole: "Club President",
      district: "74",
      division: "D",
      area: "01",
      club: "9682",
      leader: true,
      sort: "newest",
      page: 3,
    });
  });

  test("ignores unknown roles, sorts and pages rather than refusing", () => {
    const query = parseUserListQuery({
      role: "OWNER",
      officerRole: "Grand Poobah",
      sort: "random",
      page: "-2",
      club: "abc",
      leader: "no",
    });
    expect(query).toMatchObject({
      role: "",
      officerRole: "",
      sort: "name",
      page: 1,
      club: "",
      leader: false,
    });
    expect(parseUserListQuery({ officerRole: NO_OFFICER_ROLE }).officerRole).toBe(NO_OFFICER_ROLE);
  });

  test("takes the first of repeated params and caps long text", () => {
    const query = parseUserListQuery({ q: ["first", "second"], district: "x".repeat(500) });
    expect(query.q).toBe("first");
    expect(query.district.length).toBeLessThanOrEqual(100);
  });
});

describe("userListQueryString", () => {
  test("leaves defaults out and round-trips", () => {
    expect(userListQueryString(EMPTY_USER_QUERY)).toBe("");
    const query = parseUserListQuery({ q: "ann", leader: "1", sort: "newest", district: "74" });
    const text = userListQueryString(query, { page: 2 });
    expect(text).toBe("q=ann&district=74&leader=1&sort=newest&page=2");
    expect(parseUserListQuery(new URLSearchParams(text))).toEqual({ ...query, page: 2 });
  });

  test("hasUserFilters ignores sort and page", () => {
    expect(hasUserFilters({ ...EMPTY_USER_QUERY, sort: "newest", page: 4 })).toBe(false);
    expect(hasUserFilters({ ...EMPTY_USER_QUERY, leader: true })).toBe(true);
  });
});

describe("userListWhere", () => {
  test("no filters is everyone", () => {
    expect(userListWhere(EMPTY_USER_QUERY)).toEqual({});
  });

  test("each word must match one of the searchable fields", () => {
    const where = userListWhere({ ...EMPTY_USER_QUERY, q: "ann 009682" });
    const and = where.AND as { OR: Record<string, unknown>[] }[];
    expect(and).toHaveLength(2);
    expect(and[0].OR).toContainEqual({ name: { contains: "ann", mode: "insensitive" } });
    expect(and[0].OR).toContainEqual({ clubName: { contains: "ann", mode: "insensitive" } });
    // A club number with leading zeros also matches the canonical number.
    expect(and[1].OR).toContainEqual({ clubNumber: "9682" });
  });

  test("filters combine", () => {
    const where = userListWhere({
      ...EMPTY_USER_QUERY,
      role: "LEARNER",
      officerRole: NO_OFFICER_ROLE,
      district: "74",
      club: "9682",
      leader: true,
    });
    expect(where.AND).toEqual([
      { role: "LEARNER" },
      { OR: [{ officerRole: null }, { officerRole: "" }] },
      { district: { equals: "74", mode: "insensitive" } },
      { clubNumber: "9682" },
      { leaderScopes: { some: {} } },
    ]);
  });

  test("sorts are stable", () => {
    expect(userListOrderBy("name").at(-1)).toEqual({ id: "asc" });
    expect(userListOrderBy("newest")[0]).toEqual({ createdAt: "desc" });
  });
});

describe("labels", () => {
  test("club and place", () => {
    expect(clubLabel({ clubNumber: "9682", clubName: "Durban Speakers" })).toBe(
      "Durban Speakers (#9682)",
    );
    expect(clubLabel({ clubNumber: "9682", clubName: null })).toBe("Club #9682");
    expect(clubLabel({ clubNumber: null, clubName: null })).toBeNull();
    expect(placeLabel({ district: "74", division: "D", area: null })).toBe(
      "District 74 · Division D",
    );
  });

  test("latestDate", () => {
    const a = new Date("2026-01-01");
    const b = new Date("2026-02-01");
    expect(latestDate(a, null, b, undefined)).toBe(b);
    expect(latestDate(null)).toBeNull();
  });

  test("coursePercentFor averages required lessons", () => {
    const lessons = [
      { id: "v", type: "VIDEO" as const, durationSeconds: 100 },
      { id: "r", type: "READING" as const, durationSeconds: 0 },
    ];
    const progress = new Map([
      ["v", { playedSeconds: 50, completed: false }],
      ["r", { playedSeconds: 0, completed: true }],
    ]);
    expect(coursePercentFor(lessons, progress)).toBe(75);
    expect(coursePercentFor([], progress)).toBe(0);
  });
});

describe("profileChangeSummary", () => {
  const before = {
    clubNumber: "9682",
    clubName: "Durban Speakers",
    district: "74",
    division: "D",
    area: "01",
    officerRole: "Club Treasurer",
  };
  const user = { name: "Ann", email: "ann@example.test" };

  test("null when nothing changed", () => {
    expect(profileChangeSummary({ user, before, after: { ...before } })).toBeNull();
  });

  test("names the club and role before and after", () => {
    const summary = profileChangeSummary({
      user,
      before,
      after: {
        clubNumber: "1234",
        clubName: "Pretoria Talkers",
        district: "74",
        division: "B",
        area: "02",
        officerRole: "Club President",
      },
    });
    expect(summary).toBe(
      "Changed Ann <ann@example.test>'s club from Durban Speakers (#9682), District 74 · Division D · Area 01 to Pretoria Talkers (#1234), District 74 · Division B · Area 02; officer role from Club Treasurer to Club President. Past completions and credits keep the club and role they were earned under.",
    );
  });

  test("only the role, and clearing it", () => {
    expect(profileChangeSummary({ user, before, after: { ...before, officerRole: null } })).toBe(
      "Changed Ann <ann@example.test>'s officer role from Club Treasurer to no role. Past completions and credits keep the club and role they were earned under.",
    );
  });
});

describe("additional officer roles", () => {
  test("the officer-role filter matches main or additional roles", () => {
    expect(userListWhere({ ...EMPTY_USER_QUERY, officerRole: "Club Treasurer" }).AND).toEqual([
      {
        OR: [
          { officerRole: "Club Treasurer" },
          { additionalOfficerRoles: { has: "Club Treasurer" } },
        ],
      },
    ]);
  });

  test("the audit summary names every role", () => {
    const before = {
      clubNumber: "9682",
      clubName: "Durban Speakers",
      district: "74",
      division: "D",
      area: "01",
      officerRole: "Club Secretary",
      additionalOfficerRoles: [],
    };
    const user = { name: "Ann", email: "ann@example.test" };
    expect(
      profileChangeSummary({
        user,
        before,
        after: { ...before, additionalOfficerRoles: ["Club Treasurer"] },
      }),
    ).toBe(
      "Changed Ann <ann@example.test>'s officer roles from Club Secretary to Club Secretary + Club Treasurer. Past completions and credits keep the club and role they were earned under.",
    );
    expect(
      profileChangeSummary({ user, before, after: { ...before, additionalOfficerRoles: [] } }),
    ).toBeNull();
  });
});
