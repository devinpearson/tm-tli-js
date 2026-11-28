import { describe, expect, test } from "bun:test";

import {
  audienceCompletion,
  formatAudienceCompletion,
  formatTargetRoles,
  forWhomLabel,
  groupByRole,
  isRecommendedFor,
  normalizeTargetRoles,
  roundCompletionText,
} from "./recommendations";

describe("normalizeTargetRoles", () => {
  test("keeps known roles once each, in OFFICER_ROLES order", () => {
    expect(normalizeTargetRoles(["Club Treasurer", "Club President", "Club Treasurer"])).toEqual([
      "Club President",
      "Club Treasurer",
    ]);
  });

  test("an empty list means everyone", () => {
    expect(normalizeTargetRoles([])).toEqual([]);
  });

  test("refuses anything that isn't an officer role", () => {
    expect(normalizeTargetRoles(["Club President", "Treasurer"])).toBeNull();
    expect(normalizeTargetRoles(["club president"])).toBeNull();
    expect(normalizeTargetRoles([42])).toBeNull();
  });
});

describe("labels", () => {
  test("everyone or the roles in order", () => {
    expect(formatTargetRoles([])).toBe("Everyone");
    expect(formatTargetRoles(["Area Director", "Club President"])).toBe(
      "Club President, Area Director",
    );
    expect(forWhomLabel([])).toBe("For everyone");
    expect(forWhomLabel(["Club Treasurer"])).toBe("For Club Treasurer");
  });
});

describe("groupByRole", () => {
  const courses = [
    { id: "a", targetRoles: [] },
    { id: "b", targetRoles: ["Club Treasurer"] },
    { id: "c", targetRoles: ["Area Director", "Club Treasurer"] },
    { id: "d", targetRoles: ["Area Director"] },
  ];
  const roles = (item: { targetRoles: string[] }) => item.targetRoles;
  const ids = (items: { id: string }[]) => items.map((item) => item.id);

  test("courses naming the learner's role first, the rest after, order kept", () => {
    const grouped = groupByRole(courses, "Club Treasurer", roles);
    expect(ids(grouped.recommended)).toEqual(["b", "c"]);
    expect(ids(grouped.others)).toEqual(["a", "d"]);
  });

  test("courses for everyone aren't 'recommended for your role'", () => {
    expect(isRecommendedFor([], "Club Treasurer")).toBe(false);
  });

  test("officer training for every club officer is recommended to club officers only", () => {
    expect(isRecommendedFor([], "Club Treasurer", true)).toBe(true);
    expect(isRecommendedFor([], "Sergeant at Arms", true)).toBe(true);
    expect(isRecommendedFor([], "Area Director", true)).toBe(false);
    expect(isRecommendedFor([], "Other", true)).toBe(false);
    expect(isRecommendedFor([], null, true)).toBe(false);
    const items = [
      { id: "general", targetRoles: [] as string[], officer: false },
      { id: "all-officers", targetRoles: [] as string[], officer: true },
      { id: "treasurer", targetRoles: ["Club Treasurer"], officer: true },
    ];
    const grouped = groupByRole(
      items,
      "Club Treasurer",
      (i) => i.targetRoles,
      (i) => i.officer,
    );
    expect(ids(grouped.recommended)).toEqual(["all-officers", "treasurer"]);
    expect(ids(grouped.others)).toEqual(["general"]);
  });

  test("with no role set, nothing is recommended and everything is still listed", () => {
    const grouped = groupByRole(courses, null, roles);
    expect(grouped.recommended).toEqual([]);
    expect(ids(grouped.others)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("audienceCompletion", () => {
  const learnersByRole = new Map<string | null, number>([
    [null, 4],
    ["Club Treasurer", 10],
    ["Area Director", 3],
  ]);
  const completedByRole = new Map<string | null, number>([
    [null, 1],
    ["Club Treasurer", 6],
    ["Club President", 2],
  ]);

  test("a course for everyone counts every learner", () => {
    expect(audienceCompletion([], learnersByRole, completedByRole)).toEqual({
      audience: 17,
      completed: 9,
    });
  });

  test("a targeted course counts only learners whose current role it names", () => {
    expect(
      audienceCompletion(["Club Treasurer", "Area Director"], learnersByRole, completedByRole),
    ).toEqual({ audience: 13, completed: 6 });
  });

  test("wording", () => {
    expect(formatAudienceCompletion(["Club Treasurer"], { audience: 10, completed: 6 })).toBe(
      "6 of 10 learners in its target roles have completed it.",
    );
    expect(formatAudienceCompletion([], { audience: 17, completed: 1 })).toBe(
      "1 of 17 learners has completed it.",
    );
    expect(formatAudienceCompletion(["Club Treasurer"], { audience: 0, completed: 0 })).toBe(
      "No learners have these roles on their profile yet.",
    );
  });
});

describe("several roles", () => {
  test("a course for any of the learner's roles is recommended", () => {
    expect(isRecommendedFor(["Club Treasurer"], ["Club Secretary", "Club Treasurer"])).toBe(true);
    expect(isRecommendedFor(["Club President"], ["Club Secretary", "Club Treasurer"])).toBe(false);
    // Officer training for every club officer: a club role among them is enough.
    expect(isRecommendedFor([], ["Area Director", "Club President"], true)).toBe(true);
    expect(isRecommendedFor([], [], true)).toBe(false);
  });

  test("groupByRole takes every role", () => {
    const items = [{ roles: ["Club Treasurer"] }, { roles: ["Club President"] }];
    const { recommended, others } = groupByRole(
      items,
      ["Club Secretary", "Club Treasurer"],
      (item) => item.roles,
    );
    expect(recommended).toEqual([items[0]]);
    expect(others).toEqual([items[1]]);
  });
});

describe("roundCompletionText (9.7)", () => {
  test("this round's completions", () => {
    expect(roundCompletionText(0, "Round 2")).toBe("Nobody has completed it in Round 2 yet.");
    expect(roundCompletionText(1, "Round 2")).toBe("1 learner has completed it in Round 2.");
    expect(roundCompletionText(4, "Round 2")).toBe("4 learners have completed it in Round 2.");
  });
});
