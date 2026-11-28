import { describe, expect, test } from "bun:test";

import {
  leaderDashboardSummary,
  roundBannerAudience,
  roundBannerMessage,
} from "@/lib/dashboard-summary";

describe("roundBannerAudience and roundBannerMessage", () => {
  test("a club officer hears about their club's goal", () => {
    const audience = roundBannerAudience({ clubOfficer: true, leader: true });
    expect(audience).toBe("officer");
    expect(roundBannerMessage(audience)).toContain("your club's officer training goal");
  });

  test("a leader without a club office isn't told about 'your club'", () => {
    const audience = roundBannerAudience({ clubOfficer: false, leader: true });
    expect(audience).toBe("leader");
    expect(roundBannerMessage(audience)).not.toContain("your club");
    expect(roundBannerMessage(audience)).toContain("leader page");
  });

  test("anyone else", () => {
    const audience = roundBannerAudience({ clubOfficer: false, leader: false });
    expect(audience).toBe("other");
    expect(roundBannerMessage(audience)).not.toContain("your club");
  });
});

describe("leaderDashboardSummary", () => {
  test("a Division Director's card", () => {
    const summary = leaderDashboardSummary(
      [{ level: "DIVISION", district: "74", division: "D", area: null }],
      { clubs: 21, clubsMeetingGoal: 3, clubsNeedingHelp: 18, officersTrained: 40 },
    );
    expect(summary).toEqual({
      title: "Division D Director",
      linkLabel: "My division",
      headline: "3 of 21 clubs at 4 or more trained officer roles",
      detail: "18 clubs need help · 40 officer roles trained this round",
    });
  });

  test("singulars", () => {
    const summary = leaderDashboardSummary(
      [{ level: "AREA", district: "74", division: "D", area: "01" }],
      { clubs: 1, clubsMeetingGoal: 1, clubsNeedingHelp: 1, officersTrained: 1 },
    );
    expect(summary.title).toBe("Area D01 Director");
    expect(summary.linkLabel).toBe("My area");
    expect(summary.headline).toBe("1 of 1 club at 4 or more trained officer roles");
    expect(summary.detail).toBe("1 club needs help · 1 officer role trained this round");
  });
});
