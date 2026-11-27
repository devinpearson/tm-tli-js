import { describe, expect, test } from "bun:test";

import {
  areaBreakdown,
  distinctScopes,
  filterToArea,
  findClubRow,
  inAnyScope,
  type LeaderScopeFields,
  leaderNavLabel,
  leaderScopeInputSchema,
  leaderSummary,
  normalizePlace,
  rowsInScopes,
  sameScope,
  scopeDistricts,
  scopeIncludes,
  scopeLabel,
  scopeLabelWithDistrict,
  suggestedScope,
  validateLeaderScope,
} from "./leader-scopes";

const area: LeaderScopeFields = { level: "AREA", district: "74", division: "D", area: "01" };
const division: LeaderScopeFields = {
  level: "DIVISION",
  district: "74",
  division: "D",
  area: null,
};
const district: LeaderScopeFields = {
  level: "DISTRICT",
  district: "74",
  division: null,
  area: null,
};

describe("normalizePlace", () => {
  test("trims, upper-cases, drops a district's zeros and pads a numeric area", () => {
    expect(normalizePlace("district", " 074 ")).toBe("74");
    expect(normalizePlace("district", "u")).toBe("U");
    expect(normalizePlace("division", " d ")).toBe("D");
    expect(normalizePlace("area", "1")).toBe("01");
    expect(normalizePlace("area", "001")).toBe("01");
    expect(normalizePlace("area", "12")).toBe("12");
    expect(normalizePlace("area", "0a")).toBe("0A");
    expect(normalizePlace("area", "  ")).toBeNull();
    expect(normalizePlace("area", null)).toBeNull();
  });
});

describe("validateLeaderScope", () => {
  test("an area needs a division and an area, and is normalised", () => {
    expect(
      validateLeaderScope({ level: "AREA", district: "074", division: "d", area: "1" }),
    ).toEqual({ ok: true, scope: area });
    expect(
      validateLeaderScope({ level: "AREA", district: "74", division: "D", area: "d01" }),
    ).toEqual({ ok: true, scope: area });
    expect(validateLeaderScope({ level: "AREA", district: "74", division: "D" }).ok).toBe(false);
    expect(validateLeaderScope({ level: "AREA", district: "74", area: "01" }).ok).toBe(false);
  });

  test("a division needs a division and drops the area", () => {
    expect(
      validateLeaderScope({ level: "DIVISION", district: "74", division: "d", area: "01" }),
    ).toEqual({ ok: true, scope: division });
    expect(validateLeaderScope({ level: "DIVISION", district: "74", division: " " }).ok).toBe(
      false,
    );
  });

  test("a district needs only the district", () => {
    expect(validateLeaderScope({ level: "DISTRICT", district: "74", division: "D" })).toEqual({
      ok: true,
      scope: district,
    });
    expect(validateLeaderScope({ level: "DISTRICT", district: "" }).ok).toBe(false);
    expect(validateLeaderScope({ level: "DISTRICT", district: "74/../x" }).ok).toBe(false);
  });

  test("the schema refuses an unknown level", () => {
    expect(leaderScopeInputSchema.safeParse({ level: "CLUB", district: "74" }).success).toBe(false);
  });
});

describe("labels", () => {
  test("names the scope the way leaders do", () => {
    expect(scopeLabel(area)).toBe("Area D01 Director");
    expect(scopeLabel(division)).toBe("Division D Director");
    expect(scopeLabel(district)).toBe("District 74");
    expect(scopeLabelWithDistrict(area)).toBe("Area D01 Director, District 74");
    expect(scopeLabelWithDistrict(district)).toBe("District 74");
  });

  test("the nav item says my area or my division for one scope", () => {
    expect(leaderNavLabel([])).toBeNull();
    expect(leaderNavLabel([area])).toEqual({ label: "My area", short: "My area" });
    expect(leaderNavLabel([division])).toEqual({ label: "My division", short: "Division" });
    expect(leaderNavLabel([area, division])?.label).toBe("Leadership");
    expect(leaderNavLabel([district])?.label).toBe("Leadership");
  });
});

describe("scopeIncludes", () => {
  const club = { district: "74", division: "d", area: "1" };

  test("an area includes only its own area", () => {
    expect(scopeIncludes(area, club)).toBe(true);
    expect(scopeIncludes(area, { ...club, area: "02" })).toBe(false);
    expect(scopeIncludes(area, { ...club, division: "E" })).toBe(false);
    expect(scopeIncludes(area, { ...club, district: "75" })).toBe(false);
    expect(scopeIncludes(area, { ...club, area: null })).toBe(false);
  });

  test("a division includes every area in it; a district every club in it", () => {
    expect(scopeIncludes(division, { ...club, area: "02" })).toBe(true);
    expect(scopeIncludes(division, { ...club, division: "E" })).toBe(false);
    expect(scopeIncludes(district, { district: "074", division: null, area: null })).toBe(true);
    expect(scopeIncludes(district, { district: null })).toBe(false);
  });

  test("any of several scopes", () => {
    const other = { ...area, area: "03" };
    expect(inAnyScope([area, other], { ...club, area: "03" })).toBe(true);
    expect(inAnyScope([area, other], { ...club, area: "02" })).toBe(false);
    expect(inAnyScope([], club)).toBe(false);
  });
});

describe("combining scopes", () => {
  test("drops duplicates and scopes inside wider ones", () => {
    const other = { ...area, area: "02" };
    expect(distinctScopes([area, division, other])).toEqual([division]);
    expect(distinctScopes([area, { ...area }, other])).toEqual([area, other]);
  });

  test("one district each", () => {
    expect(scopeDistricts([area, division, { ...district, district: "075" }])).toEqual([
      "74",
      "75",
    ]);
  });

  test("sameScope compares normalised", () => {
    expect(sameScope(area, { ...area, division: "d", area: "1" })).toBe(true);
    expect(sameScope(area, division)).toBe(false);
  });
});

describe("rows", () => {
  const row = (clubNumber: string | null, place: Partial<LeaderScopeFields>, trained = 0) => ({
    clubNumber,
    district: "74",
    division: "D",
    area: "01",
    ...place,
    trainedCount: trained,
    meetsGoal: trained >= 4,
  });

  test("keeps real clubs in scope only", () => {
    const rows = [
      row("1", {}),
      row("2", { area: "02" }),
      row(null, {}),
      row("3", { division: "E" }),
    ];
    expect(rowsInScopes(rows, [area]).map((item) => item.clubNumber)).toEqual(["1"]);
    expect(rowsInScopes(rows, [division]).map((item) => item.clubNumber)).toEqual(["1", "2"]);
    expect(rowsInScopes(rows, []).map((item) => item.clubNumber)).toEqual([]);
  });

  test("breaks a division down by area and sums the tiles", () => {
    const rows = [row("1", {}, 4), row("2", {}, 1), row("3", { area: "02" }, 5), row(null, {}, 2)];
    expect(areaBreakdown(rows)).toEqual([
      { key: "D01", division: "D", area: "01", clubs: 2, clubsMeetingGoal: 1, officersTrained: 5 },
      { key: "D02", division: "D", area: "02", clubs: 1, clubsMeetingGoal: 1, officersTrained: 5 },
    ]);
    expect(leaderSummary(rows)).toEqual({
      clubs: 3,
      clubsMeetingGoal: 2,
      officersTrained: 10,
      clubsNeedingHelp: 1,
      goal: 4,
    });
  });

  test("filters to one area by its division and area", () => {
    const rows = [row("1", {}), row("2", { area: "2" }), row("3", { division: "E", area: "02" })];
    expect(filterToArea(rows, "d02").map((item) => item.clubNumber)).toEqual(["2"]);
    expect(filterToArea(rows, "").map((item) => item.clubNumber)).toEqual(["1", "2", "3"]);
  });

  test("finds a club by its canonical number", () => {
    const rows = [row("113", {})];
    expect(findClubRow(rows, "00000113")?.clubNumber).toBe("113");
    expect(findClubRow(rows, "114")).toBeNull();
    expect(findClubRow(rows, "abc")).toBeNull();
  });
});

describe("suggestedScope", () => {
  test("offers the person's own area, or division for a Division Director", () => {
    const profile = { district: "74", division: "d", area: "1", officerRole: "Area Director" };
    expect(suggestedScope(profile)).toEqual({
      level: "AREA",
      district: "74",
      division: "D",
      area: "01",
    });
    expect(suggestedScope({ ...profile, officerRole: "Division Director" }).level).toBe("DIVISION");
    expect(suggestedScope({ ...profile, area: null }).level).toBe("DIVISION");
    expect(
      suggestedScope({ district: "74", division: null, area: null, officerRole: null }).level,
    ).toBe("DISTRICT");
  });
});
