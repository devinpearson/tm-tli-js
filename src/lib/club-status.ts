/**
 * Who to chase for club officer training: per club and per club officer role, whether the role
 * is trained this round, in progress, registered (nobody has started) or not registered.
 *
 * Scope-agnostic on purpose. The admin Clubs report asks for every club; an Area or Division
 * Director's view asks for its own clubs with the same filters. Callers decide who may see
 * what; nothing here checks a session.
 *
 * - "Trained" comes from the round's CourseCompletion snapshots (club and role as they were when
 *   the course was finished), the same rule as buildClubReport, plus the round's TrainingCredits
 *   (training done in person, src/lib/training-credits.ts), which count the same way and show as
 *   "Trained (in person)".
 * - The other statuses come from people's profiles now (User.clubNumber, officerRole and
 *   additionalOfficerRoles): "in progress" when they have an officer-training course started,
 *   "registered" when not.
 * - Roles are counted per office, as Toastmasters does: someone holding two club offices counts
 *   for each of them (trained from the completion's snapshot of their roles, otherwise from the
 *   profile), so one person can fill two of the seven. In-person credits name a single role
 *   (TrainingCredit.officerRole) and count for that role only.
 * - Clubs: every club with a completion or a registered officer, plus every club in the district
 *   from the Toastmasters reports API when it can be reached, so clubs with nobody on TLI show.
 *
 * The rules are pure (and unit-tested); the loader at the bottom reads the database and the API.
 */

import { areaCode, canonicalClubNumber, type ListedClub, listClubs } from "@/lib/clubs";
import { csvCell } from "@/lib/csv";
import { logger } from "@/lib/logger";
import { formatOfficerRoles } from "@/lib/officer-roles";
import {
  explainOfficialDifference,
  type OfficialDifference,
  oldestAsOf,
} from "@/lib/official-count";
import { loadRoundCredits } from "@/lib/training-credits";
import {
  buildClubReport,
  CLUB_OFFICER_ROLES,
  type ClubFilters,
  type ClubOfficerRole,
  clubOfficerRoles,
  defaultReportRound,
  filterClubs,
  getTimeZone,
  listRounds,
  loadRoundCompletions,
  NO_CLUB_LABEL,
  OFFICERS_TRAINED_GOAL,
  type ReportCompletion,
  type RoundDates,
  type TrainedPerson,
  trainingMethod,
} from "@/lib/training-rounds";

export type OfficerStatus = "trained" | "in_progress" | "registered" | "not_registered";

export const OFFICER_STATUS_LABELS: Record<OfficerStatus, string> = {
  trained: "Trained",
  in_progress: "In progress",
  registered: "Registered, not started",
  not_registered: "Not registered",
};

/** A registered learner who holds a club officer role at a club, from their profile now. */
export type ClubOfficer = {
  userId: string;
  name: string;
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string | null;
  /** Further roles they hold as well (User.additionalOfficerRoles); each counts. */
  additionalOfficerRoles?: string[];
  /** Has an officer-training course in progress (started, not finished). */
  startedOfficerTraining: boolean;
};

/** Someone who holds a role at the club now and isn't trained this round. */
export type OutstandingOfficer = {
  userId: string;
  name: string;
  role: ClubOfficerRole;
  status: "in_progress" | "registered";
  /** Trained in the round before this one, not yet in this one (backlog 9.4). */
  trainedLastRound?: string;
};

export type RoleStatus = {
  role: ClubOfficerRole;
  status: OfficerStatus;
  /** Trained for this club in this role this round (completion snapshots). */
  trained: TrainedPerson[];
  /** Holding the role now and not trained this round, in progress first. */
  outstanding: OutstandingOfficer[];
};

export type ClubStatusRow = {
  /** Null only for the "No club given" bucket of completions without a club. */
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  /** "Active", "Suspended", ... from the reports API; null when it isn't listed there. */
  clubStatus: string | null;
  /** All seven club officer roles, in order. */
  roles: RoleStatus[];
  /** Roles trained this round (TLI's count). */
  trainedCount: number;
  /**
   * The count goal 9 is judged by (backlog 8.2): the higher of TLI's and Toastmasters' counts.
   * Toastmasters' records decide the goal and include training done anywhere; TLI's can be ahead
   * of a report that lags. See goalCount().
   */
  goalCount: number;
  /** Whose count `goalCount` is: "toastmasters" only when theirs is the higher. */
  goalSource: GoalSource;
  /** More roles to train to reach OFFICERS_TRAINED_GOAL, by goalCount; 0 once met. */
  needed: number;
  /** goalCount has reached OFFICERS_TRAINED_GOAL. */
  meetsGoal: boolean;
  /** Toastmasters' own count of officers trained for the matching period, when known. */
  officialTrained: number | null;
  /** The date Toastmasters' count is from ("2026-11-25"); null or absent when unknown. */
  officialAsOf?: string | null;
  /** The club is in the reports API's list for its district. */
  listed: boolean;
  /** Completions by people whose role isn't a club officer role; they don't count. */
  otherCompletions: TrainedPerson[];
};

export type GoalSource = "tli" | "toastmasters";

/**
 * The count goal 9 is judged by: Toastmasters' when it's higher than TLI's (training elsewhere,
 * or officers not on TLI), else TLI's (Toastmasters' report lags a day or more). A club meets
 * the goal when either count reaches OFFICERS_TRAINED_GOAL.
 */
export function goalCount(
  trainedCount: number,
  officialTrained: number | null,
): { count: number; source: GoalSource } {
  if (officialTrained !== null && officialTrained > trainedCount) {
    return { count: Math.min(officialTrained, CLUB_OFFICER_ROLES.length), source: "toastmasters" };
  }
  return { count: trainedCount, source: "tli" };
}

/** "Needs 3 more" / "Meets goal", with "by Toastmasters' count" when theirs decided it. */
export function goalStatusLabel(
  row: Pick<ClubStatusRow, "meetsGoal" | "needed" | "goalSource">,
  /** The round has ended: "Met goal" or "Missed by 2", not "Needs 2 more" (backlog 8.8). */
  finished = false,
): string {
  const base = finished
    ? row.meetsGoal
      ? "Met goal"
      : `Missed by ${row.needed}`
    : row.meetsGoal
      ? "Meets goal"
      : `Needs ${row.needed} more`;
  if (row.goalSource !== "toastmasters") return base;
  return finished ? `${base} (Toastmasters' count)` : `${base} by Toastmasters' count`;
}

/** Trained only through in-person credits (nobody in the role finished a course online). */
export function trainedInPersonOnly(role: Pick<RoleStatus, "status" | "trained">): boolean {
  return (
    role.status === "trained" &&
    role.trained.length > 0 &&
    role.trained.every((person) => trainingMethod(person) === "in_person")
  );
}

/** The label for a role's status: "Trained (in person)" when credited in person only. */
/**
 * A role's status as shown. In a finished round (backlog 9.4) a role that wasn't trained says so:
 * "Registered, not started" would be today's state, not the round's.
 */
export function roleStatusLabel(
  role: Pick<RoleStatus, "status" | "trained">,
  finished = false,
): string {
  if (trainedInPersonOnly(role)) return "Trained (in person)";
  if (finished && role.status !== "trained") return NOT_TRAINED_IN_ROUND;
  return OFFICER_STATUS_LABELS[role.status];
}

export const NOT_TRAINED_IN_ROUND = "Not trained in this round";

/** "trained in Round 1, not yet this round" for someone outstanding who trained last round. */
export function trainedLastRoundText(roundName: string): string {
  return `trained in ${roundName}, not yet this round`;
}

/**
 * Marks the outstanding officers who trained in the previous round (backlog 9.4), from
 * `trainedLastRound` (user id to that round's name; loadTrainedLastRound in src/lib/my-club.ts).
 */
export function markTrainedLastRound<T extends Pick<ClubStatusRow, "roles">>(
  rows: T[],
  trainedLastRound: ReadonlyMap<string, string>,
): T[] {
  if (trainedLastRound.size === 0) return rows;
  return rows.map((row) => ({
    ...row,
    roles: row.roles.map((role) => ({
      ...role,
      outstanding: role.outstanding.map((person) => {
        const round = trainedLastRound.get(person.userId);
        return round ? { ...person, trainedLastRound: round } : person;
      }),
    })),
  }));
}

/** The user ids of everyone outstanding in these rows. */
export function outstandingUserIds(rows: Pick<ClubStatusRow, "roles">[]): string[] {
  return [
    ...new Set(
      rows.flatMap((row) => row.roles.flatMap((role) => role.outstanding.map((p) => p.userId))),
    ),
  ];
}

/** Roles trained at a club, split by how: any online completion, or in-person credits only. */
export function trainedRoleCounts(row: Pick<ClubStatusRow, "roles">): {
  online: number;
  inPerson: number;
  total: number;
} {
  const trained = row.roles.filter((role) => role.status === "trained");
  const inPerson = trained.filter(trainedInPersonOnly).length;
  return { online: trained.length - inPerson, inPerson, total: trained.length };
}

/**
 * When each trained role at a club was trained: per role, the earliest of its trained people's
 * latest completion or credit in the round. Feeds explainOfficialDifference.
 */
export function roleTrainedDates(row: Pick<ClubStatusRow, "roles">): Date[] {
  return row.roles.flatMap((role) => {
    if (role.status !== "trained" || role.trained.length === 0) return [];
    const times = role.trained.map((person) => person.lastCompletedAt.getTime());
    return [new Date(Math.min(...times))];
  });
}

/**
 * The one-line reason a club's TLI and Toastmasters counts differ (src/lib/official-count.ts),
 * or null when they agree or Toastmasters' count isn't known.
 */
export function officialDifference(
  row: Pick<ClubStatusRow, "roles" | "trainedCount" | "officialTrained" | "officialAsOf">,
  options: { audience: "admin" | "leader"; now?: Date; timeZone?: string },
): OfficialDifference | null {
  return explainOfficialDifference({
    tliTrained: row.trainedCount,
    official: row.officialTrained,
    asOf: row.officialAsOf ?? null,
    trainedAt: roleTrainedDates(row),
    ...options,
  });
}

// --- Toastmasters' own counts ----------------------------------------------------------------

/**
 * Which Toastmasters training period a TLI round corresponds to, by its last day: a round ending
 * June to October is period 1 (June–August) of the Toastmasters year starting that July; one
 * ending November to May is period 2 (November–February) of the year it falls in.
 */
export function officialPeriodFor(round: Pick<RoundDates, "endsOn">): {
  fiscalYear: string;
  period: 1 | 2;
} {
  const year = round.endsOn.getUTCFullYear();
  const month = round.endsOn.getUTCMonth(); // 0 = January
  if (month >= 5 && month <= 9) return { fiscalYear: `${year}-${year + 1}`, period: 1 };
  const start = month >= 10 ? year : year - 1;
  return { fiscalYear: `${start}-${start + 1}`, period: 2 };
}

/** Toastmasters' count of officers trained for the round, or null when the listing can't say. */
export function officialTrainedCount(
  club: Pick<ListedClub, "officersTrained" | "fiscalYear">,
  round: Pick<RoundDates, "endsOn">,
): number | null {
  const { fiscalYear, period } = officialPeriodFor(round);
  if (club.fiscalYear && club.fiscalYear !== fiscalYear) return null;
  return period === 1 ? club.officersTrained.round1 : club.officersTrained.round2;
}

// --- Building the rows -----------------------------------------------------------------------

function clubKey(value: string | null | undefined): string {
  return canonicalClubNumber(value) ?? value?.trim() ?? "";
}

function firstText(...values: (string | null | undefined)[]): string | null {
  for (const value of values) {
    const text = value?.trim();
    if (text) return text;
  }
  return null;
}

/**
 * The per-club, per-role status for one round.
 *
 * - `completions`: the round's officer-training completions (loadRoundCompletions).
 * - `officers`: registered users with a club and a role (others are ignored).
 * - `listedClubs`: the reports API's clubs for the district(s), or null when unavailable.
 *
 * A person trained this round (for any club or role) is never outstanding. A role whose holders
 * are all trained under another role or club counts as "registered" with nobody outstanding.
 * Club details come from the API listing first, then the latest completion, then a profile.
 * Rows come at-risk first: furthest from the goal, then by name; "No club given" last.
 */
export function buildClubStatus(input: {
  completions: ReportCompletion[];
  officers: ClubOfficer[];
  listedClubs?: ListedClub[] | null;
  round: Pick<RoundDates, "endsOn">;
}): ClubStatusRow[] {
  const completions = input.completions.map((completion) => ({
    ...completion,
    clubNumber: clubKey(completion.clubNumber) || null,
  }));
  const report = buildClubReport(completions);
  const reportByClub = new Map(report.map((row) => [row.clubNumber ?? "", row]));
  const trainedUsers = new Set(completions.map((completion) => completion.userId));

  const officersByClub = new Map<string, ClubOfficer[]>();
  for (const officer of input.officers) {
    const key = clubKey(officer.clubNumber);
    if (!key || clubOfficerRoles(officer).length === 0) continue;
    const list = officersByClub.get(key) ?? [];
    list.push(officer);
    officersByClub.set(key, list);
  }

  const listedByClub = new Map(
    (input.listedClubs ?? []).map((club) => [clubKey(club.clubNumber), club]),
  );

  const keys = new Set<string>([
    ...reportByClub.keys(),
    ...officersByClub.keys(),
    ...listedByClub.keys(),
  ]);

  const rows: ClubStatusRow[] = [];
  for (const key of keys) {
    const reportRow = reportByClub.get(key);
    const listed = key ? listedByClub.get(key) : undefined;
    const officers = (officersByClub.get(key) ?? []).sort((a, b) => a.name.localeCompare(b.name));
    const officer = officers[0];

    const roles: RoleStatus[] = CLUB_OFFICER_ROLES.map((role) => {
      const trained = reportRow?.roles.find((item) => item.role === role)?.people ?? [];
      const holders = officers.filter((person) => clubOfficerRoles(person).includes(role));
      const outstanding: OutstandingOfficer[] = holders
        .filter((person) => !trainedUsers.has(person.userId))
        .map((person) => ({
          userId: person.userId,
          name: person.name,
          role,
          status: person.startedOfficerTraining
            ? ("in_progress" as const)
            : ("registered" as const),
        }))
        .sort((a, b) => (a.status === b.status ? 0 : a.status === "in_progress" ? -1 : 1));
      let status: OfficerStatus = "not_registered";
      if (trained.length > 0) status = "trained";
      else if (outstanding.some((person) => person.status === "in_progress"))
        status = "in_progress";
      else if (holders.length > 0) status = "registered";
      return { role, status, trained, outstanding };
    });

    const trainedCount = roles.filter((role) => role.status === "trained").length;
    const hasClub = key !== "";
    const officialTrained = listed ? officialTrainedCount(listed, input.round) : null;
    const goal = goalCount(trainedCount, hasClub ? officialTrained : null);
    rows.push({
      clubNumber: hasClub ? key : null,
      clubName: hasClub
        ? firstText(listed?.clubName, reportRow?.clubName, officer?.clubName)
        : null,
      district: firstText(listed?.district, reportRow?.district, officer?.district),
      division: firstText(listed?.division, reportRow?.division, officer?.division),
      area: firstText(listed?.area, reportRow?.area, officer?.area),
      clubStatus: listed?.status ?? null,
      roles,
      trainedCount,
      goalCount: goal.count,
      goalSource: goal.source,
      needed: hasClub ? Math.max(0, OFFICERS_TRAINED_GOAL - goal.count) : 0,
      meetsGoal: hasClub && goal.count >= OFFICERS_TRAINED_GOAL,
      officialTrained,
      officialAsOf: listed?.asOf ?? null,
      listed: Boolean(listed),
      otherCompletions: reportRow?.otherCompletions ?? [],
    });
  }

  return sortByRisk(rows);
}

/** At risk first: clubs furthest from the goal, then by name and number; no-club bucket last. */
export function sortByRisk<T extends Pick<ClubStatusRow, "clubNumber" | "clubName" | "needed">>(
  rows: T[],
): T[] {
  const name = (row: T) => (row.clubName ?? row.clubNumber ?? "").trim().toLowerCase();
  return [...rows].sort((a, b) => {
    if (!a.clubNumber !== !b.clubNumber) return a.clubNumber ? -1 : 1;
    return (
      b.needed - a.needed ||
      name(a).localeCompare(name(b)) ||
      (a.clubNumber ?? "").localeCompare(b.clubNumber ?? "", undefined, { numeric: true })
    );
  });
}

/** Keeps only the given clubs (canonical numbers compared). */
export function onlyClubs<T extends Pick<ClubStatusRow, "clubNumber">>(
  rows: T[],
  clubNumbers: string[],
): T[] {
  const wanted = new Set(clubNumbers.map(clubKey).filter(Boolean));
  return rows.filter((row) => row.clubNumber && wanted.has(row.clubNumber));
}

/**
 * Everyone outstanding at a club, role order. Someone holding two roles is listed under each;
 * use outstandingPeople to list each person once.
 */
export function outstandingOfficers(row: Pick<ClubStatusRow, "roles">): OutstandingOfficer[] {
  return row.roles.flatMap((role) => role.outstanding);
}

/** An outstanding person once, with every role they're outstanding for (role order). */
export type OutstandingPerson = OutstandingOfficer & { roles: ClubOfficerRole[] };

/**
 * Everyone outstanding at a club, each person once (for reminder emails and counts). `role` is
 * their first role; `status` is "in_progress" if they've started.
 */
export function outstandingPeople(row: Pick<ClubStatusRow, "roles">): OutstandingPerson[] {
  const people = new Map<string, OutstandingPerson>();
  for (const officer of outstandingOfficers(row)) {
    const person = people.get(officer.userId);
    if (!person) people.set(officer.userId, { ...officer, roles: [officer.role] });
    else {
      if (!person.roles.includes(officer.role)) person.roles.push(officer.role);
      if (officer.status === "in_progress") person.status = "in_progress";
    }
  }
  return [...people.values()];
}

export function summarizeClubStatus(rows: ClubStatusRow[]) {
  const clubs = rows.filter((row) => row.clubNumber);
  return {
    clubs: clubs.length,
    clubsMeetingGoal: clubs.filter((row) => row.meetsGoal).length,
    /** Fewer than OFFICERS_TRAINED_GOAL roles trained. */
    clubsAtRisk: clubs.filter((row) => !row.meetsGoal).length,
    clubsWithNoneTrained: clubs.filter((row) => row.trainedCount === 0).length,
    /** People, not roles: someone outstanding for two roles counts once. */
    officersOutstanding: clubs.reduce((sum, row) => sum + outstandingPeople(row).length, 0),
  };
}

// --- CSV -------------------------------------------------------------------------------------

function personLabel(person: TrainedPerson, withRole = false, memberNumbers = true): string {
  const roles = withRole ? formatOfficerRoles(person) : "";
  const role = roles ? ` (${roles})` : "";
  const method = trainingMethod(person);
  const inPerson =
    method === "in_person" ? " [in person]" : method === "both" ? " [online and in person]" : "";
  return `${person.name}${memberNumbers ? ` #${person.memberNumber}` : ""}${role}${inPerson}`;
}

/**
 * The Clubs report as CSV. The first columns are the ones the report has always had (trained
 * names per role); the status columns, "Needs", Toastmasters' count and who's outstanding follow,
 * then how many roles were trained in person only and whose count the goal went by. People credited in person are marked
 * "[in person]".
 *
 * `memberNumbers: false` leaves members' numbers out (the leader view's export).
 */
export function clubStatusCsv(
  rows: ClubStatusRow[],
  roundName: string,
  options: {
    memberNumbers?: boolean;
    /** The round has ended: roles not trained say so, and nobody is "outstanding" (9.4). */
    finished?: boolean;
    /** The leader view's visits (backlog 9.5): two more columns for the visit round shown. */
    visits?: ReadonlyMap<string, { visitedOn: string; reportSent: boolean }>;
  } = {},
): string {
  const memberNumbers = options.memberNumbers ?? true;
  const finished = options.finished ?? false;
  const visits = options.visits;
  const headers = [
    "Round",
    "Club number",
    "Club name",
    "District",
    "Division",
    "Area",
    "Roles trained",
    "Meets goal",
    ...CLUB_OFFICER_ROLES,
    "Other completions",
    "Needs",
    "Toastmasters count",
    "Club status",
    ...CLUB_OFFICER_ROLES.map((role) => `${role} status`),
    "Outstanding officers",
    "Roles trained in person",
    // Whose count "Meets goal" and "Needs" go by: the higher of TLI's and Toastmasters' (8.2).
    "Goal counted by",
    ...(visits ? ["Visited on", "Visit report sent"] : []),
  ];
  const lines = rows.map((row) =>
    [
      roundName,
      row.clubNumber ?? NO_CLUB_LABEL,
      row.clubName,
      row.district,
      row.division,
      // "C01", as every page writes it (backlog 9.5).
      areaCode(row) ?? "",
      `${row.trainedCount}/${CLUB_OFFICER_ROLES.length}`,
      row.clubNumber ? (row.meetsGoal ? "Yes" : "No") : "",
      ...row.roles.map((role) =>
        role.trained.map((person) => personLabel(person, false, memberNumbers)).join("; "),
      ),
      row.otherCompletions.map((person) => personLabel(person, true, memberNumbers)).join("; "),
      row.clubNumber ? row.needed : "",
      row.officialTrained,
      row.clubStatus,
      ...row.roles.map((role) => (row.clubNumber ? roleStatusLabel(role, finished) : "")),
      finished
        ? ""
        : outstandingOfficers(row)
            .map(
              (person) =>
                `${person.name} (${person.role}, ${OFFICER_STATUS_LABELS[person.status].toLowerCase()}${
                  person.trainedLastRound
                    ? `, ${trainedLastRoundText(person.trainedLastRound)}`
                    : ""
                })`,
            )
            .join("; "),
      row.clubNumber ? trainedRoleCounts(row).inPerson : "",
      row.clubNumber ? (row.goalSource === "toastmasters" ? "Toastmasters" : "TLI") : "",
      ...(visits
        ? (() => {
            const visit = row.clubNumber ? visits.get(row.clubNumber) : undefined;
            return [visit?.visitedOn ?? "", visit ? (visit.reportSent ? "Yes" : "No") : ""];
          })()
        : []),
    ]
      .map(csvCell)
      .join(","),
  );
  return [headers.map(csvCell).join(","), ...lines].join("\r\n");
}

// --- Loading ---------------------------------------------------------------------------------

/** Most districts the report lists from the reports API in one go. */
export const MAX_LISTED_DISTRICTS = 5;

export type OfficialListState = {
  /** "ok": every district listed; "unavailable": at least one couldn't be; "none": no district known. */
  state: "ok" | "unavailable" | "none";
  districts: string[];
  unavailableDistricts: string[];
  /**
   * The date Toastmasters' figures are from ("2026-11-25"): the oldest of the listed districts'
   * report dates; null when none was listed or the API didn't say.
   */
  asOf: string | null;
};

export type ClubStatusQuery = {
  round: RoundDates;
  /** District, division and area to keep (case-insensitive); empty keeps every club. */
  filters?: ClubFilters;
  /** Keep only these clubs. */
  clubNumbers?: string[];
  /** List the district's clubs from the reports API (default true). */
  includeListed?: boolean;
};

export type ClubStatusResult = { rows: ClubStatusRow[]; official: OfficialListState };

/** The districts to list: the filter's, else every district TLI has people or completions in. */
export function districtsToList(
  filters: ClubFilters | undefined,
  officers: Pick<ClubOfficer, "district">[],
  completions: Pick<ReportCompletion, "district">[],
): string[] {
  const wanted = filters?.district?.trim();
  if (wanted) return [wanted];
  const districts = [...officers, ...completions]
    .map((item) => item.district?.trim())
    .filter((value): value is string => Boolean(value));
  return [...new Set(districts)]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .slice(0, MAX_LISTED_DISTRICTS);
}

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** Registered users holding a club officer role, with whether they've started officer training. */
export async function loadClubOfficers(clubNumbers?: string[]): Promise<ClubOfficer[]> {
  const prisma = await db();
  const users = await prisma.user.findMany({
    where: {
      clubNumber: clubNumbers ? { in: clubNumbers.map(clubKey).filter(Boolean) } : { not: null },
      OR: [{ officerRole: { not: null } }, { additionalOfficerRoles: { isEmpty: false } }],
    },
    select: {
      id: true,
      name: true,
      clubNumber: true,
      clubName: true,
      district: true,
      division: true,
      area: true,
      officerRole: true,
      additionalOfficerRoles: true,
      courseProgress: {
        where: {
          status: "IN_PROGRESS",
          completedAt: null,
          course: { officerTraining: true, published: true },
        },
        select: { id: true },
        take: 1,
      },
    },
  });
  return users
    .filter((user) => clubOfficerRoles(user).length > 0)
    .map(({ id, courseProgress, ...user }) => ({
      ...user,
      userId: id,
      startedOfficerTraining: courseProgress.length > 0,
    }));
}

async function loadListedClubs(districts: string[]) {
  const results = await Promise.allSettled(districts.map((district) => listClubs({ district })));
  const clubs: ListedClub[] = [];
  const unavailableDistricts: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") clubs.push(...(result.value ?? []));
    else {
      unavailableDistricts.push(districts[index]);
      logger.warn("Listing a district's clubs failed", {
        district: districts[index],
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  });
  return { clubs, unavailableDistricts, asOf: oldestAsOf(clubs.map((club) => club.asOf)) };
}

/**
 * Per-club officer-training status for a round, for any scope: pass `filters` (district,
 * division, area) or `clubNumbers`. When the reports API is down the rows still come, from TLI's
 * own data only, and `official.state` says "unavailable".
 */
export async function loadClubStatus(query: ClubStatusQuery): Promise<ClubStatusResult> {
  const [courseCompletions, credits, officers] = await Promise.all([
    loadRoundCompletions(query.round),
    loadRoundCredits(query.round),
    loadClubOfficers(query.clubNumbers),
  ]);
  // In-person credits count exactly like completions (buildClubReport keeps them apart).
  const completions = [...courseCompletions, ...credits];

  const districts =
    query.includeListed === false ? [] : districtsToList(query.filters, officers, completions);
  const {
    clubs: listedClubs,
    unavailableDistricts,
    asOf,
  } = districts.length
    ? await loadListedClubs(districts)
    : { clubs: [], unavailableDistricts: [], asOf: null };

  let rows = buildClubStatus({ completions, officers, listedClubs, round: query.round });
  if (query.clubNumbers) rows = onlyClubs(rows, query.clubNumbers);
  if (query.filters) rows = filterClubs(rows, query.filters);

  return {
    rows,
    official: {
      state: districts.length === 0 ? "none" : unavailableDistricts.length ? "unavailable" : "ok",
      districts,
      unavailableDistricts,
      asOf,
    },
  };
}

/**
 * The admin Clubs report: `roundId` if it exists, else the default round, with every club
 * (unfiltered, so the filter menus can list every district, division and area).
 */
export async function loadClubStatusReport(roundId?: string | null) {
  const timeZone = getTimeZone();
  const rounds = await listRounds();
  const round =
    rounds.find((item) => item.id === roundId) ?? defaultReportRound(rounds, new Date(), timeZone);
  if (!round) {
    const official: OfficialListState = {
      state: "none",
      districts: [],
      unavailableDistricts: [],
      asOf: null,
    };
    return { rounds, round: null, timeZone, rows: [] as ClubStatusRow[], official };
  }
  const { rows, official } = await loadClubStatus({ round });
  return { rounds, round, timeZone, rows, official };
}
