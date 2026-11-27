/**
 * The admin overview's "Current round" section: the question asked every month, how many clubs
 * have four of seven officers trained this round, which are at risk and how long is left.
 *
 * Built from the Clubs report's rows (loadClubStatus), so the numbers match /admin/clubs. The
 * rules are pure (and unit-tested); the loader at the bottom reads the database and the API.
 */

import {
  type ClubStatusRow,
  loadClubStatus,
  type OfficialListState,
  sortByRisk,
  trainedRoleCounts,
} from "@/lib/club-status";
import {
  CLUB_OFFICER_ROLES,
  currentRound,
  DEFAULT_TIME_ZONE,
  dateKey,
  daysLeftInRound,
  getTimeZone,
  listRounds,
  localDateKey,
  type RoundDates,
} from "@/lib/training-rounds";

/** A round ending within this many days (counting today) is "ending soon". */
export const ROUND_ENDING_SOON_DAYS = 14;

/** How many at-risk clubs the overview lists. */
export const OVERVIEW_AT_RISK_LIMIT = 5;

export function isRoundEndingSoon(daysLeft: number): boolean {
  return daysLeft <= ROUND_ENDING_SOON_DAYS;
}

/** The next round to start after today, or null. */
export function nextUpcomingRound<T extends RoundDates>(
  rounds: T[],
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): T | null {
  const today = localDateKey(now, timeZone);
  return (
    [...rounds]
      .filter((round) => dateKey(round.startsOn) > today)
      .sort((a, b) => a.startsOn.getTime() - b.startsOn.getTime())[0] ?? null
  );
}

/** Clubs below the goal, furthest from it first (the "No club given" bucket is left out). */
export function topAtRiskClubs<T extends ClubStatusRow>(
  rows: T[],
  limit = OVERVIEW_AT_RISK_LIMIT,
): T[] {
  return sortByRisk(rows.filter((row) => row.clubNumber && !row.meetsGoal)).slice(0, limit);
}

/** The Clubs report filtered to a club's area (or division, or district), for the round. */
export function clubsReportHref(
  club: Pick<ClubStatusRow, "district" | "division" | "area">,
  roundId?: string,
): string {
  const params = new URLSearchParams();
  if (roundId) params.set("round", roundId);
  if (club.district) params.set("district", club.district);
  if (club.district && club.division) params.set("division", club.division);
  if (club.district && club.division && club.area) params.set("area", club.area);
  const query = params.toString();
  return query ? `/admin/clubs?${query}` : "/admin/clubs";
}

export type RoundOverviewSummary = {
  /** Clubs counted (every listed club when the reports API answered, else clubs on TLI). */
  clubs: number;
  /** "all": every club in the district(s) from the reports API; "tli": only clubs on TLI. */
  clubScope: "all" | "tli";
  clubsMeetingGoal: number;
  clubsAtRisk: number;
  clubsWithNoneTrained: number;
  /** Club officer roles trained across all clubs, split by how. */
  rolesTrained: { online: number; inPerson: number; total: number };
  /** Club officer roles across all clubs (clubs × 7). */
  roleSlots: number;
  topAtRisk: ClubStatusRow[];
};

/** The overview numbers for a round's club rows. */
export function summarizeRoundOverview(
  rows: ClubStatusRow[],
  official: Pick<OfficialListState, "state">,
  limit = OVERVIEW_AT_RISK_LIMIT,
): RoundOverviewSummary {
  const clubs = rows.filter((row) => row.clubNumber);
  const rolesTrained = { online: 0, inPerson: 0, total: 0 };
  for (const club of clubs) {
    const counts = trainedRoleCounts(club);
    rolesTrained.online += counts.online;
    rolesTrained.inPerson += counts.inPerson;
    rolesTrained.total += counts.total;
  }
  return {
    clubs: clubs.length,
    clubScope: official.state === "ok" ? "all" : "tli",
    clubsMeetingGoal: clubs.filter((row) => row.meetsGoal).length,
    clubsAtRisk: clubs.filter((row) => !row.meetsGoal).length,
    clubsWithNoneTrained: clubs.filter((row) => row.trainedCount === 0).length,
    rolesTrained,
    roleSlots: clubs.length * CLUB_OFFICER_ROLES.length,
    topAtRisk: topAtRiskClubs(clubs, limit),
  };
}

// --- Loading ---------------------------------------------------------------------------------

export type RoundOverview =
  | { state: "no_round"; upcoming: RoundDates | null; timeZone: string }
  | {
      state: "open";
      round: RoundDates;
      daysLeft: number;
      endingSoon: boolean;
      timeZone: string;
      official: OfficialListState;
      summary: RoundOverviewSummary;
    };

/**
 * The current round's overview: one loadClubStatus call (which lists each district once from
 * the reports API, through its cache). When the API is down the counts come from TLI's own data.
 */
export async function loadRoundOverview(now: Date = new Date()): Promise<RoundOverview> {
  const timeZone = getTimeZone();
  const rounds = await listRounds();
  const round = currentRound(rounds, now, timeZone);
  if (!round) {
    return { state: "no_round", upcoming: nextUpcomingRound(rounds, now, timeZone), timeZone };
  }
  const { rows, official } = await loadClubStatus({ round });
  const daysLeft = daysLeftInRound(round, now, timeZone);
  return {
    state: "open",
    round,
    daysLeft,
    endingSoon: isRoundEndingSoon(daysLeft),
    timeZone,
    official,
    summary: summarizeRoundOverview(rows, official),
  };
}
