/**
 * "My club": a club officer's view of their own club's officer training this round (backlog 6.4).
 *
 * Club membership is self-declared on the profile, so what an officer sees of other people is
 * kept to the minimum a Club President needs to chase the club: each role's holder by first name
 * and last initial, and a plain status. No scores, emails, member numbers or dates, and only for
 * the club on the viewer's own profile now.
 *
 * The rules are pure (and unit-tested); loadMyClub at the bottom reads the database.
 */

import {
  clubReminderActions,
  clubWhatsAppMessage,
  loadLastClubReminders,
  shortName,
} from "@/lib/club-reminders";

/** Re-exported: "Pat P." (defined beside the reminder labels, which use it too). */
export { shortName };

import {
  type ClubStatusRow,
  type GoalSource,
  loadClubStatus,
  type OfficerStatus,
} from "@/lib/club-status";
import { canonicalClubNumber } from "@/lib/clubs";
import {
  CLUB_OFFICER_ROLES,
  type ClubOfficerRole,
  clubOfficerRoles,
  getCurrentRound,
  getTimeZone,
  OFFICERS_TRAINED_GOAL,
  type RoundDates,
  roundEndsLabel,
  roundForCompletion,
} from "@/lib/training-rounds";

// --- Who may view ----------------------------------------------------------------------------

export type ClubViewer = {
  clubNumber: string | null;
  officerRole: string | null;
  /** Further roles they hold; any club officer role among them gives access too. */
  additionalOfficerRoles?: string[] | null;
};

export type ClubAccess =
  | { allowed: true; clubNumber: string; role: ClubOfficerRole }
  /** `missing` lists what the profile needs: a valid club number, a club officer role, or both. */
  | { allowed: false; missing: ("club" | "officer_role")[] };

/**
 * Whether a user may see "My club", from their profile as stored (never the session): they need a
 * valid club number and one of the seven club officer roles (main or additional; `role` is the
 * first of them). They see that club only.
 */
export function clubAccess(user: ClubViewer | null | undefined): ClubAccess {
  const clubNumber = canonicalClubNumber(user?.clubNumber);
  const role = user ? (clubOfficerRoles(user)[0] ?? null) : null;
  if (clubNumber && role) return { allowed: true, clubNumber, role };
  const missing: ("club" | "officer_role")[] = [];
  if (!clubNumber) missing.push("club");
  if (!role) missing.push("officer_role");
  return { allowed: false, missing };
}

export function canViewClub(user: ClubViewer | null | undefined): boolean {
  return clubAccess(user).allowed;
}

/**
 * The club officers who may send "Remind outstanding officers" for their own club (backlog 8.4):
 * the President, and the VP Education, who usually looks after training. The per-club limit is
 * shared with leaders and admins, so nobody gets it twice.
 */
export const CLUB_REMINDER_SENDER_ROLES: readonly ClubOfficerRole[] = [
  "Club President",
  "Vice President Education",
];

/** Whether this officer may remind their own club (a club, and a sender role among theirs). */
export function canRemindOwnClub(user: ClubViewer | null | undefined): boolean {
  if (!clubAccess(user).allowed) return false;
  return clubOfficerRoles(user).some((role) => CLUB_REMINDER_SENDER_ROLES.includes(role));
}

// --- What they see ---------------------------------------------------------------------------

/** Plain statuses for officers (the admin report's labels are more detailed). */
export const MY_CLUB_STATUS_LABELS: Record<OfficerStatus, string> = {
  trained: "Done",
  in_progress: "Started",
  registered: "Not started",
  not_registered: "Nobody registered",
};

export type MyClubPerson = {
  name: string;
  you: boolean;
  /**
   * Not done this round, but trained in the round before (backlog 8.1): that round's name, so
   * the page can say they haven't lost their record, they just need to retrain.
   */
  trainedLastRound?: string | null;
};

export type MyClubRole = {
  role: ClubOfficerRole;
  status: OfficerStatus;
  label: string;
  /** Who's trained for the role (when done), else who holds it and hasn't finished. */
  people: MyClubPerson[];
};

export type MyClubView = {
  clubNumber: string;
  clubName: string | null;
  round: { id: string; name: string; endsLabel: string };
  trainedCount: number;
  /** The count goal 9 is judged by, and whose it is (ClubStatusRow.goalCount). */
  goalCount: number;
  goalSource: GoalSource;
  total: number;
  needed: number;
  meetsGoal: boolean;
  roles: MyClubRole[];
  whatsAppMessage: string;
};

/**
 * "3 of 7 trained, needs 1 more" or "4 of 7 trained, goal reached"; when Toastmasters' count is
 * higher, it says so: "1 of 7 trained on TLI; Toastmasters counts 5, goal reached".
 */
export function clubProgressLabel(
  view: Pick<MyClubView, "trainedCount" | "needed"> &
    Partial<Pick<MyClubView, "goalCount" | "goalSource">>,
): string {
  const total = CLUB_OFFICER_ROLES.length;
  const outcome = view.needed > 0 ? `needs ${view.needed} more` : "goal reached";
  if (view.goalSource === "toastmasters" && view.goalCount !== undefined) {
    return `${view.trainedCount} of ${total} trained on TLI; Toastmasters counts ${view.goalCount}, ${outcome}`;
  }
  return `${view.trainedCount} of ${total} trained, ${outcome}`;
}

/**
 * The officer's view of one club row: only names (short, the viewer marked as "you"), roles and
 * statuses. Nothing else from the row (member numbers, courses, dates, places) is carried over.
 */
export function buildMyClubView(input: {
  row: ClubStatusRow;
  clubNumber: string;
  viewerId: string;
  round: RoundDates;
  origin: string;
  now?: Date;
  timeZone?: string;
  /** Officers trained in the previous round, by user id: that round's name (backlog 8.1). */
  trainedLastRound?: ReadonlyMap<string, string>;
}): MyClubView {
  const { row, viewerId, round } = input;
  const person = (userId: string, name: string, outstanding = false): MyClubPerson => ({
    name: shortName(name),
    you: userId === viewerId,
    ...(outstanding && input.trainedLastRound?.has(userId)
      ? { trainedLastRound: input.trainedLastRound.get(userId) }
      : {}),
  });
  const roles = row.roles.map((role) => ({
    role: role.role,
    status: role.status,
    label: MY_CLUB_STATUS_LABELS[role.status],
    people:
      role.status === "trained"
        ? role.trained.map((item) => person(item.userId, item.name))
        : role.outstanding.map((item) => person(item.userId, item.name, true)),
  }));
  return {
    clubNumber: input.clubNumber,
    clubName: row.clubName,
    round: {
      id: round.id,
      name: round.name,
      endsLabel: roundEndsLabel(round, input.now ?? new Date(), input.timeZone),
    },
    trainedCount: row.trainedCount,
    goalCount: row.goalCount,
    goalSource: row.goalSource,
    total: CLUB_OFFICER_ROLES.length,
    needed: row.needed,
    meetsGoal: row.meetsGoal,
    roles,
    // First names only, as for leaders: the club's group may include members who aren't officers.
    whatsAppMessage: clubWhatsAppMessage({
      club: row,
      roundName: round.name,
      roundEndsOn: round.endsOn,
      url: input.origin,
    }),
  };
}

/** A club with nobody on TLI and nothing done yet (when the status rows don't include it). */
export function emptyClubRow(clubNumber: string, clubName: string | null): ClubStatusRow {
  return {
    clubNumber,
    clubName,
    district: null,
    division: null,
    area: null,
    clubStatus: null,
    roles: CLUB_OFFICER_ROLES.map((role) => ({
      role,
      status: "not_registered" as const,
      trained: [],
      outstanding: [],
    })),
    trainedCount: 0,
    goalCount: 0,
    goalSource: "tli",
    needed: OFFICERS_TRAINED_GOAL,
    meetsGoal: false,
    officialTrained: null,
    listed: false,
    otherCompletions: [],
  };
}

// --- Loading ---------------------------------------------------------------------------------

export type MyClubResult =
  | { state: "not_officer"; missing: ("club" | "officer_role")[] }
  | { state: "no_round"; clubNumber: string; clubName: string | null }
  | {
      state: "ok";
      view: MyClubView;
      /** The reminder buttons, for a President or VP Education (with `withReminders`). */
      reminders: ReturnType<typeof clubReminderActions> | null;
    };

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** Whether the user may see "My club", from their profile in the database (for the nav). */
export async function loadCanViewClub(userId: string): Promise<boolean> {
  const prisma = await db();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { clubNumber: true, officerRole: true, additionalOfficerRoles: true },
  });
  return canViewClub(user);
}

/**
 * The signed-in user's club, from their profile in the database. `round` skips looking up the
 * current round (pass null for "none open"); `origin` is the link in the WhatsApp message. The reports API isn't asked: the club's name comes
 * from TLI's own data, so the page and the dashboard card cost no outside call.
 */
export async function loadMyClub(
  userId: string,
  options: {
    origin?: string;
    round?: RoundDates | null;
    now?: Date;
    /** Work out the reminder buttons too (the My club page; the dashboard card doesn't). */
    withReminders?: boolean;
  } = {},
): Promise<MyClubResult> {
  const prisma = await db();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { clubNumber: true, clubName: true, officerRole: true, additionalOfficerRoles: true },
  });
  const access = clubAccess(user);
  if (!access.allowed) return { state: "not_officer", missing: access.missing };

  const round = options.round === undefined ? await getCurrentRound() : options.round;
  const clubName = user?.clubName?.trim() || null;
  if (!round) return { state: "no_round", clubNumber: access.clubNumber, clubName };

  const { rows } = await loadClubStatus({
    round,
    clubNumbers: [access.clubNumber],
    includeListed: false,
  });
  const row =
    rows.find((item) => item.clubNumber === access.clubNumber) ??
    emptyClubRow(access.clubNumber, clubName);
  if (!row.clubName) row.clubName = clubName;
  const outstandingIds = row.roles.flatMap((role) => role.outstanding.map((item) => item.userId));
  const trainedLastRound = await loadTrainedLastRound(outstandingIds, round);
  const now = options.now ?? new Date();
  const reminders =
    options.withReminders && canRemindOwnClub(user)
      ? clubReminderActions({
          club: row,
          round,
          last:
            (await loadLastClubReminders(round.id, [access.clubNumber])).get(access.clubNumber) ??
            null,
          now,
          timeZone: getTimeZone(),
          origin: options.origin ?? "",
          endpoint: OWN_CLUB_REMINDER_ENDPOINT,
          viewerId: userId,
        })
      : null;

  return {
    state: "ok",
    view: buildMyClubView({
      row,
      clubNumber: access.clubNumber,
      viewerId: userId,
      round,
      origin: options.origin ?? "",
      now: options.now,
      timeZone: getTimeZone(),
      trainedLastRound,
    }),
    reminders,
  };
}

/** Where a club officer's reminder goes (src/app/api/club/reminders). */
export const OWN_CLUB_REMINDER_ENDPOINT = "/api/club/reminders";

/** The round that ended last before `round` began, or null. */
export function previousRound<T extends RoundDates>(rounds: T[], round: RoundDates): T | null {
  const earlier = rounds
    .filter((item) => item.endsOn.getTime() < round.startsOn.getTime())
    .sort((a, b) => b.endsOn.getTime() - a.endsOn.getTime());
  return earlier[0] ?? null;
}

/**
 * Of these people, who finished officer training (online or credited in person) in the round
 * before `round`, by user id, with that round's name. My club and the leader and admin club
 * reports use it (backlogs 8.1, 9.4).
 */
export async function loadTrainedLastRound(
  userIds: string[],
  round: RoundDates,
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (userIds.length === 0) return found;
  const prisma = await db();
  const rounds = await prisma.trainingRound.findMany();
  const previous = previousRound(rounds, round);
  if (!previous) return found;
  const timeZone = getTimeZone();
  // A day either side of the round's dates, then the exact rule (the district's time zone).
  const DAY_MS = 24 * 60 * 60 * 1000;
  const [completions, credits] = await Promise.all([
    prisma.courseCompletion.findMany({
      where: {
        userId: { in: userIds },
        course: { officerTraining: true },
        completedAt: {
          gte: new Date(previous.startsOn.getTime() - DAY_MS),
          lt: new Date(previous.endsOn.getTime() + 2 * DAY_MS),
        },
      },
      select: { userId: true, completedAt: true },
    }),
    prisma.trainingCredit.findMany({
      where: { userId: { in: userIds }, roundId: previous.id },
      select: { userId: true },
    }),
  ]);
  for (const completion of completions) {
    if (roundForCompletion([previous], completion.completedAt, timeZone)) {
      found.set(completion.userId, previous.name);
    }
  }
  for (const credit of credits) found.set(credit.userId, previous.name);
  return found;
}
