/**
 * The admin overview's "Current round" section: the question asked every month, how many clubs
 * have four of seven officers trained this round, which are closest to it and how long is left.
 *
 * Built from the Clubs report's rows (loadClubStatus), so the numbers match /admin/clubs. The
 * rules are pure (and unit-tested); the loader at the bottom reads the database and the API.
 */

import { CLOSEST_TO_GOAL_LIMIT, closestToGoalClubs } from "@/lib/club-sections";
import {
  type ClubStatusRow,
  loadClubStatus,
  type OfficialListState,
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

/** How many clubs the overview lists as closest to the goal. */
export const OVERVIEW_CLOSEST_LIMIT = CLOSEST_TO_GOAL_LIMIT;

export function isRoundEndingSoon(daysLeft: number): boolean {
  return daysLeft <= ROUND_ENDING_SOON_DAYS;
}

/**
 * For this many days after a round opens, clubs short of the goal aren't "at risk" yet: a day into
 * Round 2 every club is (backlog 8.8). The overview says how long the round has run instead.
 */
export const ROUND_EARLY_DAYS = 14;

/** Whole days since the round's first day, in `timeZone`: 0 on the first day. */
export function daysIntoRound(
  round: Pick<RoundDates, "startsOn">,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): number {
  const today = Date.parse(`${localDateKey(now, timeZone)}T00:00:00Z`);
  return Math.max(
    0,
    Math.round((today - Date.parse(`${dateKey(round.startsOn)}T00:00:00Z`)) / 86_400_000),
  );
}

/** The round has been open fewer than ROUND_EARLY_DAYS days. */
export function isRoundEarly(daysIn: number): boolean {
  return daysIn < ROUND_EARLY_DAYS;
}

/** "Round 2 started today", "… yesterday", "… 5 days ago". */
export function roundAgeText(roundName: string, daysIn: number): string {
  if (daysIn <= 0) return `${roundName} started today`;
  if (daysIn === 1) return `${roundName} started yesterday`;
  return `${roundName} started ${daysIn} days ago`;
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
  /** Quick wins: clubs below the goal closest to it, with someone on TLI first. */
  closestToGoal: ClubStatusRow[];
};

/** The overview numbers for a round's club rows. */
export function summarizeRoundOverview(
  rows: ClubStatusRow[],
  official: Pick<OfficialListState, "state">,
  limit = OVERVIEW_CLOSEST_LIMIT,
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
    closestToGoal: closestToGoalClubs(clubs, limit),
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
      /** Days since the round opened (0 on its first day). */
      daysIn: number;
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
    daysIn: daysIntoRound(round, now, timeZone),
    timeZone,
    official,
    summary: summarizeRoundOverview(rows, official),
  };
}
