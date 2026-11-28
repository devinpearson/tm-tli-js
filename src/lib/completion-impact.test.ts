import { describe, expect, test } from "bun:test";

import {
  type CompletionSnapshot,
  completionImpact,
  completionImpactMessage,
  completionImpactSummary,
  formatCompletionDate,
  joinWithAnd,
} from "@/lib/completion-impact";

const round = {
  name: "Round 2",
  startsOn: new Date("2026-11-01T00:00:00Z"),
  endsOn: new Date("2027-02-28T00:00:00Z"),
};
const during = new Date("2026-11-27T10:00:00Z");
const after = new Date("2027-03-10T10:00:00Z");

const nomsa: CompletionSnapshot = {
  officerRole: "Club Secretary",
  additionalOfficerRoles: ["Club Treasurer"],
  clubNumber: "00001234",
  clubName: "Durban Umgeni",
  completedAt: during,
};
const viewer = {
  clubNumber: "1234",
  officerRole: "Club Secretary",
  additionalOfficerRoles: ["Club Treasurer"],
};
const club = (trainedCount: number) => ({
  clubName: "Durban Umgeni",
  trainedCount,
  needed: Math.max(0, 4 - trainedCount),
  meetsGoal: trainedCount >= 4,
});

function impactFor(overrides: Partial<Parameters<typeof completionImpact>[0]> = {}) {
  return completionImpact({
    completion: nomsa,
    officerTraining: true,
    round,
    club: club(3),
    viewer,
    now: during,
    ...overrides,
  });
}

describe("joinWithAnd", () => {
  test("joins lists the way the app writes them", () => {
    expect(joinWithAnd([])).toBe("");
    expect(joinWithAnd(["Club Secretary"])).toBe("Club Secretary");
    expect(joinWithAnd(["Club Secretary", "Club Treasurer"])).toBe(
      "Club Secretary and Club Treasurer",
    );
    expect(joinWithAnd(["A", "B", "C"])).toBe("A, B and C");
  });
});

describe("completionImpact", () => {
  test("a course that isn't officer training says nothing about rounds", () => {
    const impact = impactFor({ officerTraining: false });
    expect(impact).toBeNull();
    expect(completionImpactMessage(impact)).toBeNull();
    expect(completionImpactSummary(impact)).toBeNull();
  });

  test("both roles counted, the club's total now and a link to My club", () => {
    const impact = impactFor();
    expect(impact).toMatchObject({
      kind: "counted",
      roles: ["Club Secretary", "Club Treasurer"],
      clubNumber: "1234",
      roundOpen: true,
      clubLink: true,
    });
    expect(completionImpactMessage(impact)).toEqual({
      text: "Counted for Club Secretary and Club Treasurer in Round 2 · Durban Umgeni is now 3 of 7, needs 1 more.",
      link: { href: "/club", label: "See My club" },
    });
  });

  test("the goal reached this round", () => {
    expect(completionImpactMessage(impactFor({ club: club(4) }))?.text).toBe(
      "Counted for Club Secretary and Club Treasurer in Round 2 · Durban Umgeni has reached 4 of 7 — goal 9 done for this round.",
    );
  });

  test("a round that has ended says how the club finished it", () => {
    expect(completionImpactMessage(impactFor({ now: after }))?.text).toBe(
      "Counted for Club Secretary and Club Treasurer in Round 2 · Durban Umgeni ended Round 2 at 3 of 7, 1 short of goal 9.",
    );
    expect(completionImpactMessage(impactFor({ now: after, club: club(5) }))?.text).toBe(
      "Counted for Club Secretary and Club Treasurer in Round 2 · Durban Umgeni reached 5 of 7 in Round 2 — goal 9 done.",
    );
  });

  test("only club officer roles count", () => {
    const impact = impactFor({
      completion: {
        ...nomsa,
        officerRole: "Area Director",
        additionalOfficerRoles: ["Club Treasurer"],
      },
    });
    expect(impact).toMatchObject({ kind: "counted", roles: ["Club Treasurer"] });
  });

  test("no My club link when the viewer can't open it or now has another club", () => {
    expect(
      impactFor({ viewer: { ...viewer, officerRole: null, additionalOfficerRoles: [] } }),
    ).toMatchObject({ clubLink: false });
    expect(impactFor({ viewer: { ...viewer, clubNumber: "999" } })).toMatchObject({
      clubLink: false,
    });
    expect(completionImpactMessage(impactFor({ viewer: null }))?.link).toBeNull();
  });

  test("without the club's total it still says the roles and the club", () => {
    expect(completionImpactMessage(impactFor({ club: null }))?.text).toBe(
      "Counted for Club Secretary and Club Treasurer in Round 2 at Durban Umgeni.",
    );
    expect(
      completionImpactMessage(impactFor({ club: null, completion: { ...nomsa, clubName: null } }))
        ?.text,
    ).toBe("Counted for Club Secretary and Club Treasurer in Round 2 at Club 1234.");
  });

  test("officer training but no club officer role: point at the profile", () => {
    const impact = impactFor({
      completion: { ...nomsa, officerRole: "Other", additionalOfficerRoles: [] },
    });
    expect(impact).toEqual({ kind: "no_club", roundName: "Round 2", missing: ["officer_role"] });
    expect(completionImpactMessage(impact)).toEqual({
      text: "Counts for officer training in Round 2, but your profile had no club officer role when you finished, so it doesn't count for a club. Add your club and role on your profile.",
      link: { href: "/profile", label: "Update your profile" },
    });
    expect(completionImpactSummary(impact)).toBe(
      "Officer training · Round 2 · not counted for a club (no club officer role on your profile)",
    );
  });

  test("officer training but no club, or neither", () => {
    const noClub = impactFor({ completion: { ...nomsa, clubNumber: null } });
    expect(noClub).toMatchObject({ kind: "no_club", missing: ["club"] });
    expect(completionImpactMessage(noClub)?.text).toContain("your profile had no club when");
    const neither = impactFor({
      completion: { ...nomsa, clubNumber: " ", officerRole: null, additionalOfficerRoles: [] },
    });
    expect(neither).toMatchObject({ kind: "no_club", missing: ["club", "officer_role"] });
    expect(completionImpactMessage(neither)?.text).toContain("no club or club officer role");
  });

  test("finished outside any round", () => {
    const impact = impactFor({ round: null });
    expect(impact).toEqual({ kind: "outside_round" });
    expect(completionImpactMessage(impact)).toEqual({
      text: "Finished outside a training round, so it doesn't count for a club.",
      link: null,
    });
    expect(completionImpactSummary(impact)).toBe(
      "Officer training · finished outside a training round, so not counted for a club",
    );
  });

  test("the certificate list's compact form names roles, club and round, no total", () => {
    expect(completionImpactSummary(impactFor())).toBe(
      "Counted for Club Secretary and Club Treasurer · Durban Umgeni · Round 2",
    );
  });
});

describe("formatCompletionDate", () => {
  test("writes the day the app's way", () => {
    expect(formatCompletionDate(new Date("2026-11-27T10:00:00Z"), "UTC")).toBe("27 November 2026");
  });

  test("uses the district's time zone, like the round lookup", () => {
    const lateEvening = new Date("2026-11-27T23:30:00Z");
    expect(formatCompletionDate(lateEvening, "UTC")).toBe("27 November 2026");
    expect(formatCompletionDate(lateEvening, "Africa/Johannesburg")).toBe("28 November 2026");
  });
});
