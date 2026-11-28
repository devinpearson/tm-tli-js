/**
 * "What did my completion count for?" (backlog 7.4). After finishing an officer-training course a
 * learner sees which of their club offices it counted for and where their club now stands:
 * "Counted for Club Secretary and Club Treasurer in Round 2 · Durban Umgeni is now 3 of 7, needs
 * 1 more." The certificate list shows a compact form of the same snapshot, without the live total.
 *
 * What a completion counted for comes from its CourseCompletion snapshot (club and roles as they
 * were when it was finished), the same rule the Clubs report and My club use; the club total is
 * the club's status for the round now (src/lib/club-status.ts).
 *
 * The rules are pure (and unit-tested); the loader at the bottom reads the database.
 */

import { canonicalClubNumber } from "@/lib/clubs";
import { type ClubViewer, canViewClub } from "@/lib/my-club";
import {
  CLUB_OFFICER_ROLES,
  type ClubOfficerRole,
  clubOfficerRoles,
  DEFAULT_TIME_ZONE,
  getTimeZone,
  type RoundDates,
  roundForCompletion,
  roundStatus,
} from "@/lib/training-rounds";

/** The CourseCompletion fields that decide what it counted for. */
export type CompletionSnapshot = {
  officerRole: string | null;
  additionalOfficerRoles?: readonly string[] | null;
  clubNumber: string | null;
  clubName: string | null;
  completedAt: Date;
};

/** The club's officer-training status for the round now (a ClubStatusRow has these). */
export type ClubTotal = {
  clubName: string | null;
  trainedCount: number;
  /** The count goal 9 is judged by (higher of TLI's and Toastmasters'); trainedCount if absent. */
  goalCount?: number;
  needed: number;
  meetsGoal: boolean;
};

export type CompletionImpact =
  /** Finished outside every training round. */
  | { kind: "outside_round" }
  /** In a round, but the snapshot has no club, no club officer role, or neither. */
  | { kind: "no_club"; roundName: string; missing: ("club" | "officer_role")[] }
  | {
      kind: "counted";
      roundName: string;
      /** The round is still open (so the club total can still change). */
      roundOpen: boolean;
      roles: ClubOfficerRole[];
      clubNumber: string;
      clubName: string;
      /** The club's total for the round now; null when it isn't known. */
      club: { trainedCount: number; total: number; needed: number; meetsGoal: boolean } | null;
      /** The viewer can open My club for this same club. */
      clubLink: boolean;
    };

/** "A", "A and B", "A, B and C". */
export function joinWithAnd(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function clubKey(value: string | null | undefined): string | null {
  return canonicalClubNumber(value) ?? (value?.trim() || null);
}

/**
 * What a completion counted for. Null for a course that isn't officer training (nothing to say
 * about rounds or clubs). `round` is the round the completion falls in (roundForCompletion);
 * `club` the club's current status for that round; `viewer` the learner's profile now, for the
 * My club link (only when it's the same club as the snapshot).
 */
export function completionImpact(input: {
  completion: CompletionSnapshot;
  officerTraining: boolean;
  round: Pick<RoundDates, "name" | "startsOn" | "endsOn"> | null;
  club?: ClubTotal | null;
  viewer?: ClubViewer | null;
  now?: Date;
  timeZone?: string;
}): CompletionImpact | null {
  const { completion, round } = input;
  if (!input.officerTraining) return null;
  if (!round) return { kind: "outside_round" };

  const clubNumber = clubKey(completion.clubNumber);
  const roles = clubOfficerRoles(completion);
  if (!clubNumber || roles.length === 0) {
    const missing: ("club" | "officer_role")[] = [];
    if (!clubNumber) missing.push("club");
    if (roles.length === 0) missing.push("officer_role");
    return { kind: "no_club", roundName: round.name, missing };
  }

  const club = input.club ?? null;
  const viewerClub = clubKey(input.viewer?.clubNumber);
  return {
    kind: "counted",
    roundName: round.name,
    roundOpen:
      roundStatus(
        { id: "", ...round },
        input.now ?? new Date(),
        input.timeZone ?? DEFAULT_TIME_ZONE,
      ) === "current",
    roles,
    clubNumber,
    clubName: club?.clubName?.trim() || completion.clubName?.trim() || `Club ${clubNumber}`,
    club: club
      ? {
          // The count goal 9 is judged by: Toastmasters' when it's higher (backlog 8.2).
          trainedCount: club.goalCount ?? club.trainedCount,
          total: CLUB_OFFICER_ROLES.length,
          needed: club.needed,
          meetsGoal: club.meetsGoal,
        }
      : null,
    clubLink: canViewClub(input.viewer) && viewerClub === clubNumber,
  };
}

export type ImpactMessage = {
  text: string;
  link: { href: string; label: string } | null;
};

function missingLabel(missing: ("club" | "officer_role")[]): string {
  if (missing.length === 2) return "no club or club officer role";
  return missing[0] === "club" ? "no club" : "no club officer role";
}

/** The club's total for the round: "Durban Umgeni is now 3 of 7, needs 1 more". */
function clubTotalText(impact: Extract<CompletionImpact, { kind: "counted" }>): string | null {
  const { club, clubName, roundName } = impact;
  if (!club) return null;
  const count = `${club.trainedCount} of ${club.total}`;
  if (impact.roundOpen) {
    return club.meetsGoal
      ? `${clubName} has reached ${count} — goal 9 done for this round`
      : `${clubName} is now ${count}, needs ${club.needed} more`;
  }
  return club.meetsGoal
    ? `${clubName} reached ${count} in ${roundName} — goal 9 done`
    : `${clubName} ended ${roundName} at ${count}, ${club.needed} short of goal 9`;
}

/**
 * The full message for the course and lesson pages, with the club's total now. Null when there's
 * nothing to say (not officer training).
 */
export function completionImpactMessage(impact: CompletionImpact | null): ImpactMessage | null {
  if (!impact) return null;
  switch (impact.kind) {
    case "outside_round":
      return {
        text: "Finished outside a training round, so it doesn't count for a club.",
        link: null,
      };
    case "no_club":
      return {
        text: `Counts for officer training in ${impact.roundName}, but your profile had ${missingLabel(impact.missing)} when you finished, so it doesn't count for a club. Add your club and role on your profile.`,
        link: { href: "/profile", label: "Update your profile" },
      };
    case "counted": {
      const counted = `Counted for ${joinWithAnd(impact.roles)} in ${impact.roundName}`;
      const total = clubTotalText(impact);
      return {
        text: total ? `${counted} · ${total}.` : `${counted} at ${impact.clubName}.`,
        link: impact.clubLink ? { href: "/club", label: "See My club" } : null,
      };
    }
  }
}

/**
 * The compact form for the certificate list: what the completion counted for when it was
 * finished, no live total. "Counted for Club Secretary and Club Treasurer · Durban Umgeni ·
 * Round 2". Null when there's nothing to say.
 */
export function completionImpactSummary(impact: CompletionImpact | null): string | null {
  if (!impact) return null;
  switch (impact.kind) {
    case "outside_round":
      return "Officer training · finished outside a training round, so not counted for a club";
    case "no_club":
      return `Officer training · ${impact.roundName} · not counted for a club (${missingLabel(impact.missing)} on your profile)`;
    case "counted":
      return `Counted for ${joinWithAnd(impact.roles)} · ${impact.clubName} · ${impact.roundName}`;
  }
}

/**
 * "27 November 2026": the day a course was completed, in the district's time zone (TLI_TIME_ZONE),
 * the same day that decides which round it counts for. Learner pages use it for "Completed on".
 */
export function formatCompletionDate(instant: Date, timeZone: string = getTimeZone()): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(instant);
}

// Database helpers. Prisma is imported inside them so the rules above can be unit-tested
// without a database connection.

/**
 * What the learner's latest completion of a course counted for, as the course and lesson pages
 * show it (with the club's total now). Null when the course isn't officer training or they
 * haven't completed it.
 */
export async function loadCompletionImpact(
  userId: string,
  course: { id: string; officerTraining: boolean },
  options: { now?: Date } = {},
): Promise<CompletionImpact | null> {
  if (!course.officerTraining) return null;
  const { prisma } = await import("@/lib/prisma");
  const [completion, viewer, rounds] = await Promise.all([
    prisma.courseCompletion.findFirst({
      where: { userId, courseId: course.id },
      orderBy: { completedAt: "desc" },
      select: {
        officerRole: true,
        additionalOfficerRoles: true,
        clubNumber: true,
        clubName: true,
        completedAt: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { clubNumber: true, officerRole: true, additionalOfficerRoles: true },
    }),
    prisma.trainingRound.findMany(),
  ]);
  if (!completion) return null;

  const timeZone = getTimeZone();
  const round = roundForCompletion(rounds, completion.completedAt, timeZone);
  const base = { completion, officerTraining: true, round, viewer, now: options.now, timeZone };
  const impact = completionImpact(base);
  if (!round || impact?.kind !== "counted") return impact;

  const { loadClubStatus } = await import("@/lib/club-status");
  const { rows } = await loadClubStatus({
    round,
    clubNumbers: [impact.clubNumber],
    includeListed: false,
  });
  const club = rows.find((row) => row.clubNumber === impact.clubNumber) ?? null;
  return completionImpact({ ...base, club });
}
