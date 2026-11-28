/**
 * What the dashboard says to whom (backlog 7.7): the round banner talks about "your club's"
 * officer training goal only to club officers, and leaders get a short summary of their area or
 * division. Pure and unit-tested; the dashboard page loads the data.
 */

import type { LeaderScopeFields } from "@/lib/leader-scopes";
import { leaderNavLabel, scopeLabel } from "@/lib/leader-scopes";
import { OFFICERS_TRAINED_GOAL } from "@/lib/training-rounds";

/** Who the round banner is for: a club officer, a district leader without a club office, or anyone else. */
export type RoundBannerAudience = "officer" | "leader" | "other";

export function roundBannerAudience(input: {
  clubOfficer: boolean;
  leader: boolean;
}): RoundBannerAudience {
  if (input.clubOfficer) return "officer";
  return input.leader ? "leader" : "other";
}

/** The sentence after the round's name and end date. */
export function roundBannerMessage(audience: RoundBannerAudience): string {
  const courses = "Courses marked “Counts for officer training”";
  if (audience === "officer") {
    return `${courses} and finished in this round count towards your club's officer training goal.`;
  }
  if (audience === "leader") {
    return `${courses} count towards a club's goal when its officers finish them in this round. Your clubs' progress is on your leader page.`;
  }
  return `${courses} count towards a club's officer training goal when a club officer finishes them in this round.`;
}

export type LeaderDashboardSummary = {
  /** "Division D Director" or "Area D01 Director · Area D02 Director". */
  title: string;
  /** "My division", "My area" or "Leadership": the link's text, as in the navigation. */
  linkLabel: string;
  /** "3 of 21 clubs at 4 or more trained officer roles". */
  headline: string;
  /** "12 clubs need help · 40 officer roles trained". */
  detail: string;
};

/** The leader's card on the dashboard, from the leader view's rows for the current round. */
export function leaderDashboardSummary(
  scopes: LeaderScopeFields[],
  summary: {
    clubs: number;
    clubsMeetingGoal: number;
    clubsNeedingHelp: number;
    officersTrained: number;
  },
): LeaderDashboardSummary {
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  return {
    title: scopes.map(scopeLabel).join(" · "),
    linkLabel: leaderNavLabel(scopes)?.label ?? "Leadership",
    headline: `${summary.clubsMeetingGoal} of ${plural(summary.clubs, "club")} at ${OFFICERS_TRAINED_GOAL} or more trained officer roles`,
    detail: `${summary.clubsNeedingHelp} ${summary.clubsNeedingHelp === 1 ? "club needs" : "clubs need"} help · ${plural(summary.officersTrained, "officer role")} trained this round`,
  };
}
