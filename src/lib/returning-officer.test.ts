import { describe, expect, test } from "bun:test";

import {
  needsRoleCheck,
  ROLE_CHECK_WINDOW_DAYS,
  retakeOffers,
  retakeOfferText,
  startHereCandidates,
} from "@/lib/returning-officer";

const day = (value: string) => new Date(`${value}T00:00:00Z`);

const rounds = [
  { id: "r1", name: "Round 1", startsOn: day("2026-06-01"), endsOn: day("2026-08-31") },
  { id: "r2", name: "Round 2", startsOn: day("2026-11-27"), endsOn: day("2027-02-28") },
];

describe("retakeOffers", () => {
  const course = { id: "core", officerTraining: true, published: true };

  test("an officer-training course completed last round can count for this one", () => {
    const offers = retakeOffers({
      courses: [course],
      completed: new Set(["core"]),
      completions: [{ courseId: "core", completedAt: new Date("2026-07-10T17:20:00Z") }],
      rounds,
      now: new Date("2026-11-28T10:00:00Z"),
    });
    expect(offers.get("core")).toEqual({
      courseId: "core",
      roundName: "Round 2",
      earlierRoundName: "Round 1",
    });
    expect(retakeOfferText(offers.get("core") ?? { roundName: "", earlierRoundName: null })).toBe(
      "Completed in Round 1. Start again so it counts for Round 2.",
    );
  });

  test("not when already completed this round, between rounds, or for other courses", () => {
    const base = {
      completed: new Set(["core", "vpe"]),
      rounds,
      now: new Date("2026-11-28T10:00:00Z"),
    };
    expect(
      retakeOffers({
        ...base,
        courses: [course],
        completions: [{ courseId: "core", completedAt: new Date("2026-11-27T19:00:00Z") }],
      }).size,
    ).toBe(0);
    expect(
      retakeOffers({
        ...base,
        courses: [course],
        completions: [{ courseId: "core", completedAt: new Date("2026-07-10T10:00:00Z") }],
        now: new Date("2026-10-01T10:00:00Z"),
      }).size,
    ).toBe(0);
    expect(
      retakeOffers({
        ...base,
        courses: [{ id: "vpe", officerTraining: false, published: true }],
        completions: [{ courseId: "vpe", completedAt: new Date("2026-07-10T10:00:00Z") }],
      }).size,
    ).toBe(0);
  });

  test("completed outside any round still offers it, without naming a round", () => {
    const offers = retakeOffers({
      courses: [course],
      completed: new Set(["core"]),
      completions: [{ courseId: "core", completedAt: new Date("2026-10-01T10:00:00Z") }],
      rounds,
      now: new Date("2026-11-28T10:00:00Z"),
    });
    expect(retakeOfferText(offers.get("core") ?? { roundName: "", earlierRoundName: null })).toBe(
      "Completed. Start again so it counts for Round 2.",
    );
  });
});

describe("startHereCandidates", () => {
  const item = (id: string, targetRoles: string[], status = "NOT_STARTED") => ({
    id,
    course: { targetRoles },
    state: { status },
  });

  test("never suggests another role's course they haven't started", () => {
    const recommended = [item("vpe", ["Vice President Education"])];
    const others = [
      item("area", ["Area Director"]),
      item("everyone", []),
      item("division", ["Division Director"], "IN_PROGRESS"),
    ];
    expect(startHereCandidates(recommended, others).map((entry) => entry.id)).toEqual([
      "division",
      "vpe",
      "everyone",
    ]);
  });
});

describe("needsRoleCheck", () => {
  const round = { startsOn: day("2026-11-27") };
  const base = {
    hasOfficerRole: true,
    roleConfirmedAt: null,
    createdAt: day("2026-06-20"),
    round,
    now: new Date("2026-11-28T10:00:00Z"),
  };

  test("asks an officer registered before the round who hasn't confirmed since", () => {
    expect(needsRoleCheck(base)).toBe(true);
    expect(needsRoleCheck({ ...base, roleConfirmedAt: day("2026-07-01") })).toBe(true);
  });

  test("not once confirmed, for new registrants, without a role or round, or late in a round", () => {
    expect(needsRoleCheck({ ...base, roleConfirmedAt: new Date("2026-11-27T12:00:00Z") })).toBe(
      false,
    );
    expect(needsRoleCheck({ ...base, createdAt: new Date("2026-11-27T08:00:00Z") })).toBe(false);
    expect(needsRoleCheck({ ...base, hasOfficerRole: false })).toBe(false);
    expect(needsRoleCheck({ ...base, round: null })).toBe(false);
    const late = new Date(round.startsOn.getTime() + (ROLE_CHECK_WINDOW_DAYS + 1) * 86_400_000);
    expect(needsRoleCheck({ ...base, now: late })).toBe(false);
  });
});
