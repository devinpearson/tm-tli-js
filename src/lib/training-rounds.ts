import { z } from "zod";

import { OFFICER_ROLES } from "@/lib/constants";
import { officerRolesOf, type RoleHolder } from "@/lib/officer-roles";

/**
 * Club officer training rounds (Distinguished Club Program goal 9: at least four of the seven
 * club officers trained in each training period).
 *
 * Rounds are calendar dates, first and last day inclusive. A completion is an instant, so it is
 * turned into a calendar date in one time zone, `TLI_TIME_ZONE` (an IANA name such as
 * "Africa/Johannesburg"), defaulting to UTC. Use the district's time zone so a course finished
 * late on the last day of a round still counts for that round.
 *
 * Dates are handled as "YYYY-MM-DD" keys, which compare correctly as strings.
 */

/** The seven club officer roles. The rest of OFFICER_ROLES are district roles or "Other". */
export const CLUB_OFFICER_ROLES = OFFICER_ROLES.slice(0, 7);
export type ClubOfficerRole = (typeof CLUB_OFFICER_ROLES)[number];

/** Officers trained per round for a club to meet DCP goal 9. */
export const OFFICERS_TRAINED_GOAL = 4;

export const DEFAULT_TIME_ZONE = "UTC";

/** Label for completions whose learner gave no club number. */
export const NO_CLUB_LABEL = "No club given";

export type RoundDates = {
  id: string;
  name: string;
  /** Calendar dates: Prisma returns @db.Date columns as midnight UTC. */
  startsOn: Date;
  endsOn: Date;
};

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** The time zone for turning completion instants into dates: `TLI_TIME_ZONE`, else UTC. */
export function getTimeZone(value: string | undefined = process.env.TLI_TIME_ZONE): string {
  const timeZone = value?.trim();
  if (!timeZone) return DEFAULT_TIME_ZONE;
  if (!isValidTimeZone(timeZone)) {
    logger.warn("TLI_TIME_ZONE is not a known time zone; using UTC", { timeZone });
    return DEFAULT_TIME_ZONE;
  }
  return timeZone;
}

/** The calendar date of a stored @db.Date value. */
export function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The calendar date an instant falls on in a time zone. */
export function localDateKey(instant: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Parses "YYYY-MM-DD" into the Date to store in a @db.Date column, or null if it isn't a date. */
export function parseDateKey(value: string): Date | null {
  if (!DATE_KEY_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || dateKey(date) !== value) return null;
  return date;
}

function containsDay(round: RoundDates, day: string): boolean {
  return dateKey(round.startsOn) <= day && day <= dateKey(round.endsOn);
}

/** The round a completion falls in, or null. Rounds don't overlap, so there is at most one. */
export function roundForCompletion<T extends RoundDates>(
  rounds: T[],
  completedAt: Date,
  timeZone: string = DEFAULT_TIME_ZONE,
): T | null {
  const day = localDateKey(completedAt, timeZone);
  return rounds.find((round) => containsDay(round, day)) ?? null;
}

/** The round today falls in, or null between rounds. */
export function currentRound<T extends RoundDates>(
  rounds: T[],
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): T | null {
  return roundForCompletion(rounds, now, timeZone);
}

export type RoundStatus = "current" | "upcoming" | "past";

export function roundStatus(
  round: RoundDates,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): RoundStatus {
  const today = localDateKey(now, timeZone);
  if (today < dateKey(round.startsOn)) return "upcoming";
  if (today > dateKey(round.endsOn)) return "past";
  return "current";
}

/**
 * The round the Clubs report opens on: the current one, else the most recent one that has
 * started, else the next one to start.
 */
export function defaultReportRound<T extends RoundDates>(
  rounds: T[],
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): T | null {
  const current = currentRound(rounds, now, timeZone);
  if (current) return current;
  const today = localDateKey(now, timeZone);
  const byStart = [...rounds].sort((a, b) => a.startsOn.getTime() - b.startsOn.getTime());
  const started = byStart.filter((round) => dateKey(round.startsOn) <= today);
  return started.at(-1) ?? byStart[0] ?? null;
}

/** The request body for creating or editing a round; validateRound checks the rules. */
export const roundInputSchema = z.object({
  name: z.string().max(200),
  startsOn: z.string().max(20),
  endsOn: z.string().max(20),
});

export type RoundInput = z.infer<typeof roundInputSchema>;

export type RoundValidation =
  | { ok: true; value: { name: string; startsOn: Date; endsOn: Date } }
  | { ok: false; error: string };

/**
 * Checks a round being created or edited. `others` are the rounds already saved; when editing,
 * pass `editingId` so the round isn't compared with itself.
 */
export function validateRound(
  input: RoundInput,
  others: RoundDates[],
  editingId?: string,
): RoundValidation {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Give the round a name, such as “July–December 2026”." };
  if (name.length > 100) return { ok: false, error: "Keep the name to 100 characters or fewer." };

  const startsOn = parseDateKey(input.startsOn);
  const endsOn = parseDateKey(input.endsOn);
  if (!startsOn) return { ok: false, error: "Choose the first day of the round." };
  if (!endsOn) return { ok: false, error: "Choose the last day of the round." };
  if (endsOn < startsOn) {
    return { ok: false, error: "The last day can't be before the first day." };
  }

  const clash = others.find(
    (round) => round.id !== editingId && round.startsOn <= endsOn && startsOn <= round.endsOn,
  );
  if (clash) {
    return {
      ok: false,
      error: `These dates overlap “${clash.name}” (${dateKey(clash.startsOn)} to ${dateKey(clash.endsOn)}). Rounds can't overlap, or a completion would count twice.`,
    };
  }

  return { ok: true, value: { name, startsOn, endsOn } };
}

/** The club officer role a free-text role names, or null for district roles, "Other" or none. */
export function clubOfficerRole(role: string | null | undefined): ClubOfficerRole | null {
  const normalized = role?.trim().toLowerCase();
  if (!normalized) return null;
  return CLUB_OFFICER_ROLES.find((item) => item.toLowerCase() === normalized) ?? null;
}

/**
 * Every club officer role a person holds (main role first), each once. Toastmasters counts
 * officer training per office, so someone holding two club offices fills both once trained.
 */
export function clubOfficerRoles(holder: RoleHolder | null | undefined): ClubOfficerRole[] {
  const roles: ClubOfficerRole[] = [];
  for (const value of officerRolesOf(holder)) {
    const role = clubOfficerRole(value);
    if (role && !roles.includes(role)) roles.push(role);
  }
  return roles;
}

/** The learner snapshot on a CourseCompletion, as the report needs it. */
export type ReportCompletion = {
  userId: string;
  name: string;
  memberNumber: string;
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string | null;
  /** Further roles held at completion (CourseCompletion.additionalOfficerRoles); credits have none. */
  additionalOfficerRoles?: string[];
  courseTitle: string;
  completedAt: Date;
  /**
   * Set when this isn't a course completion but an admin's TrainingCredit (training done in
   * person, src/lib/training-credits.ts); courseTitle is then a label only.
   */
  credit?: { reason: string };
};

export type TrainedPerson = {
  userId: string;
  name: string;
  memberNumber: string;
  /** The role from their most recent completion in the round. */
  officerRole: string | null;
  /** The additional roles from that same completion; they count too. */
  additionalOfficerRoles?: string[];
  /** Officer-training courses finished online this round; empty when only credited in person. */
  courses: string[];
  lastCompletedAt: Date;
  /** Reasons of in-person training credits this round (TrainingCredit); absent or empty if none. */
  inPerson?: string[];
};

export type TrainingMethod = "online" | "in_person" | "both";

/** How someone was trained this round: TLI's courses, credited in person, or both. */
export function trainingMethod(
  person: Pick<TrainedPerson, "courses" | "inPerson">,
): TrainingMethod {
  const inPerson = (person.inPerson?.length ?? 0) > 0;
  if (!inPerson) return "online";
  return person.courses.length > 0 ? "both" : "in_person";
}

export const TRAINING_METHOD_LABELS: Record<TrainingMethod, string> = {
  online: "Online",
  in_person: "In person",
  both: "Online and in person",
};

export type ClubRow = {
  /** Null for the "No club given" bucket. */
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  /** All seven club officer roles, in order, with who was trained for each. */
  roles: { role: ClubOfficerRole; people: TrainedPerson[] }[];
  rolesCovered: number;
  meetsGoal: boolean;
  /** People whose role isn't a club officer role. They don't count towards the goal. */
  otherCompletions: TrainedPerson[];
};

/**
 * Groups one round's officer-training completions by club.
 *
 * - Club details (name, district, division, area) come from the club's most recent completion.
 * - A person counts once per club per round, whatever number of officer-training courses they
 *   finished, under the roles of their most recent completion in the round: the main role and
 *   any additional ones. Toastmasters counts officer training per office, so one person holding
 *   two offices covers both (two of the seven).
 * - A role is covered when at least one person holds it; the goal is met with four roles.
 * - In-person training credits (entries with `credit`) count exactly like completions; their
 *   reasons go in `inPerson` rather than `courses`.
 */
export function buildClubReport(completions: ReportCompletion[]): ClubRow[] {
  const sorted = [...completions].sort((a, b) => a.completedAt.getTime() - b.completedAt.getTime());
  const clubs = new Map<string, { latest: ReportCompletion; people: Map<string, TrainedPerson> }>();

  for (const completion of sorted) {
    const key = completion.clubNumber?.trim() || "";
    let club = clubs.get(key);
    if (!club) {
      club = { latest: completion, people: new Map() };
      clubs.set(key, club);
    }
    club.latest = completion;

    let person = club.people.get(completion.userId);
    if (person) {
      person.officerRole = completion.officerRole;
      person.additionalOfficerRoles = completion.additionalOfficerRoles ?? [];
      person.name = completion.name;
      person.lastCompletedAt = completion.completedAt;
    } else {
      person = {
        userId: completion.userId,
        name: completion.name,
        memberNumber: completion.memberNumber,
        officerRole: completion.officerRole,
        additionalOfficerRoles: completion.additionalOfficerRoles ?? [],
        courses: [],
        lastCompletedAt: completion.completedAt,
      };
      club.people.set(completion.userId, person);
    }
    if (completion.credit) {
      person.inPerson = [...(person.inPerson ?? []), completion.credit.reason];
    } else if (!person.courses.includes(completion.courseTitle)) {
      person.courses.push(completion.courseTitle);
    }
  }

  const rows: ClubRow[] = [];
  for (const [key, club] of clubs) {
    const people = [...club.people.values()].sort((a, b) => a.name.localeCompare(b.name));
    const roles = CLUB_OFFICER_ROLES.map((role) => ({
      role,
      people: people.filter((person) => clubOfficerRoles(person).includes(role)),
    }));
    const rolesCovered = roles.filter((role) => role.people.length > 0).length;
    rows.push({
      clubNumber: key || null,
      clubName: key ? club.latest.clubName : null,
      district: club.latest.district,
      division: club.latest.division,
      area: club.latest.area,
      roles,
      rolesCovered,
      meetsGoal: key !== "" && rolesCovered >= OFFICERS_TRAINED_GOAL,
      otherCompletions: people.filter((person) => clubOfficerRoles(person).length === 0),
    });
  }

  const sortKey = (value: string | null) => value?.trim().toLowerCase() ?? "￿";
  return rows.sort((a, b) => {
    if (!a.clubNumber !== !b.clubNumber) return a.clubNumber ? -1 : 1;
    return (
      sortKey(a.district).localeCompare(sortKey(b.district), undefined, { numeric: true }) ||
      sortKey(a.division).localeCompare(sortKey(b.division)) ||
      sortKey(a.area).localeCompare(sortKey(b.area), undefined, { numeric: true }) ||
      sortKey(a.clubName ?? a.clubNumber).localeCompare(sortKey(b.clubName ?? b.clubNumber))
    );
  });
}

export type ClubFilters = { district?: string; division?: string; area?: string };

/** Where a club sits; every club report row has these. */
export type ClubPlace = { district: string | null; division: string | null; area: string | null };

function matches(value: string | null, filter: string | undefined): boolean {
  const wanted = filter?.trim().toLowerCase();
  return !wanted || value?.trim().toLowerCase() === wanted;
}

export function filterClubs<T extends ClubPlace>(rows: T[], filters: ClubFilters): T[] {
  return rows.filter(
    (row) =>
      matches(row.district, filters.district) &&
      matches(row.division, filters.division) &&
      matches(row.area, filters.area),
  );
}

/** The distinct districts, divisions and areas in the report, for filter menus. */
export function filterOptions(rows: ClubPlace[]) {
  const distinct = (pick: (row: ClubPlace) => string | null) =>
    [...new Set(rows.map(pick).filter((value): value is string => Boolean(value?.trim())))].sort(
      (a, b) => a.localeCompare(b, undefined, { numeric: true }),
    );
  return {
    districts: distinct((row) => row.district),
    divisions: distinct((row) => row.division),
    areas: distinct((row) => row.area),
  };
}

/**
 * One CSV cell: quoted, with quotes doubled, and a leading ' on values a spreadsheet would read
 * as a formula (starting with = + - @, or a tab or carriage return).
 */
// One escaper for every CSV export: quoting and spreadsheet-formula neutralising.
export { csvCell } from "@/lib/csv";

import { logger } from "@/lib/logger";

/**
 * Whether a learner may start an officer-training course again: it's complete, a round is
 * running, and none of their completions of it fall in that round.
 */
export function canRetake(input: {
  officerTraining: boolean;
  completed: boolean;
  completionDates: Date[];
  round: RoundDates | null;
  timeZone?: string;
}): boolean {
  const { round } = input;
  if (!input.officerTraining || !input.completed || !round) return false;
  return !input.completionDates.some(
    (completedAt) =>
      roundForCompletion([round], completedAt, input.timeZone ?? DEFAULT_TIME_ZONE) !== null,
  );
}

// Database helpers. Prisma is imported inside them so the rules above can be unit-tested
// without a database connection.

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** "28 February 2027": a round's calendar date, as learners read it. */
export function formatRoundDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Whole days left in a round, counting today as a day it's open (so the last day is "1 day left").
 * Dates are compared as calendar days in `timeZone`.
 */
export function daysLeftInRound(
  round: RoundDates,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): number {
  const today = parseDateKey(localDateKey(now, timeZone));
  if (!today) return 0;
  const end = Date.UTC(
    round.endsOn.getUTCFullYear(),
    round.endsOn.getUTCMonth(),
    round.endsOn.getUTCDate(),
  );
  return Math.max(0, Math.round((end - today.getTime()) / 86_400_000) + 1);
}

/** "ends 28 February 2027 · 94 days left" (or "last day today"). */
export function roundEndsLabel(
  round: RoundDates,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const days = daysLeftInRound(round, now, timeZone);
  const left = days <= 1 ? "last day today" : `${days} days left`;
  return `ends ${formatRoundDate(round.endsOn)} · ${left}`;
}

/** The training round open today, in the district's time zone (TLI_TIME_ZONE), or null. */
export async function getCurrentRound() {
  return currentRound(await listRounds(), new Date(), getTimeZone());
}

/** The round a completion counted for, or null when it fell outside every round. */
export async function getRoundForCompletion(completedAt: Date) {
  return roundForCompletion(await listRounds(), completedAt, getTimeZone());
}

export async function listRounds() {
  const prisma = await db();
  return prisma.trainingRound.findMany({ orderBy: { startsOn: "desc" } });
}

/** The current round if the learner may retake this course for it (see canRetake). */
export async function getRetakeRound(userId: string, courseId: string) {
  const prisma = await db();
  const [course, progress, completions, rounds] = await Promise.all([
    prisma.course.findUnique({
      where: { id: courseId },
      select: { officerTraining: true, published: true },
    }),
    prisma.courseProgress.findUnique({
      where: { userId_courseId: { userId, courseId } },
      select: { completedAt: true },
    }),
    prisma.courseCompletion.findMany({
      where: { userId, courseId },
      select: { completedAt: true },
    }),
    prisma.trainingRound.findMany(),
  ]);

  const timeZone = getTimeZone();
  const round = currentRound(rounds, new Date(), timeZone);
  const eligible = canRetake({
    // An unpublished course can't be retaken: learners can't open it.
    officerTraining: (course?.published && course.officerTraining) ?? false,
    completed: Boolean(progress?.completedAt),
    completionDates: completions.map((completion) => completion.completedAt),
    round,
    timeZone,
  });
  return eligible && round ? round.name : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Officer-training completions in a round, as the report needs them. */
export async function loadRoundCompletions(round: RoundDates): Promise<ReportCompletion[]> {
  const prisma = await db();
  const timeZone = getTimeZone();
  // Widen by a day each side so every time zone's view of the round is fetched, then keep only
  // the completions whose local date is in the round.
  const completions = await prisma.courseCompletion.findMany({
    where: {
      course: { officerTraining: true },
      completedAt: {
        gte: new Date(round.startsOn.getTime() - DAY_MS),
        lt: new Date(round.endsOn.getTime() + 2 * DAY_MS),
      },
    },
    select: {
      userId: true,
      name: true,
      memberNumber: true,
      clubNumber: true,
      clubName: true,
      district: true,
      division: true,
      area: true,
      officerRole: true,
      additionalOfficerRoles: true,
      courseTitle: true,
      completedAt: true,
    },
  });
  return completions.filter(
    (completion) => roundForCompletion([round], completion.completedAt, timeZone) !== null,
  );
}

/**
 * Creates a round, or updates `editingId`, after validateRound. The check and the write share a
 * serializable transaction so two admins saving at once can't create overlapping rounds.
 * Returns the error message to show, or the saved round.
 */
export async function saveRound(
  input: RoundInput,
  editingId?: string,
): Promise<{ ok: true; round: RoundDates } | { ok: false; error: string; status: number }> {
  const prisma = await db();
  return prisma.$transaction(
    async (tx) => {
      if (editingId && !(await tx.trainingRound.findUnique({ where: { id: editingId } }))) {
        return { ok: false as const, error: "That round no longer exists.", status: 404 };
      }
      const others = await tx.trainingRound.findMany();
      const result = validateRound(input, others, editingId);
      if (!result.ok) return { ok: false as const, error: result.error, status: 400 };
      const round = editingId
        ? await tx.trainingRound.update({ where: { id: editingId }, data: result.value })
        : await tx.trainingRound.create({ data: result.value });
      return { ok: true as const, round };
    },
    { isolationLevel: "Serializable" },
  );
}

/** What to tell the admin when saveRound throws. */
export function roundSaveFailure(error: unknown): { error: string; status: number } {
  // P2034: a serialization failure, because another admin saved a round at the same moment.
  if ((error as { code?: unknown } | null)?.code === "P2034") {
    return { error: "Another round was saved at the same time. Try again.", status: 409 };
  }
  logger.error("Saving a training round failed", { error });
  return { error: "Unable to save the round.", status: 500 };
}
