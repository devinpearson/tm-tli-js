/**
 * The progress report (/admin/reports): one row per learner per course they're enrolled in
 * (enrolled = has a CourseProgress). The query itself is getReportData in src/lib/queries.ts;
 * this module holds everything around it that doesn't need a database: reading the filters,
 * pagination, turning database rows into report rows, and the CSV columns.
 *
 * No database access here, so the tests run without DATABASE_URL. The reports panel imports this
 * in the browser, so nothing here may import a module that reaches Prisma (training-rounds does).
 */

import type { CourseProgressStatus, LessonType } from "@prisma/client";

import { canonicalClubNumber } from "@/lib/clubs";
import { formatStatus } from "@/lib/courses";
import type { CsvValue } from "@/lib/csv";
import { formatOfficerRoles } from "@/lib/officer-roles";

export const REPORT_PAGE_SIZE = 50;

/** Rows fetched per query while streaming the CSV export. */
export const REPORT_CSV_BATCH_SIZE = 500;

export const REPORT_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
] as const satisfies readonly CourseProgressStatus[];

export type ReportFilters = {
  courseId?: string;
  district?: string;
  /** Canonical (no leading zeros) when it's a club number. */
  clubNumber?: string;
  officerRole?: string;
  status?: CourseProgressStatus;
  /** Only learners who completed the course during this training round (backlog 8.7). */
  roundId?: string;
};

/**
 * The round filter as the query needs it: the round's first and last days ("YYYY-MM-DD") and the
 * district's time zone, in which a completion's instant becomes a day.
 */
export type ReportRoundWindow = { startsOn: string; endsOn: string; timeZone: string };

type QueryInput = URLSearchParams | Record<string, string | string[] | undefined>;

function read(input: QueryInput, key: string): string | undefined {
  const raw = input instanceof URLSearchParams ? input.get(key) : input[key];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value ? value : undefined;
}

/** Filters and page from a query string. Unknown statuses and bad page numbers are ignored. */
export function parseReportQuery(input: QueryInput): { filters: ReportFilters; page: number } {
  const status = read(input, "status");
  const clubNumber = read(input, "clubNumber");
  const filters: ReportFilters = {};

  const courseId = read(input, "courseId");
  if (courseId) filters.courseId = courseId;
  const district = read(input, "district");
  if (district) filters.district = district;
  if (clubNumber) filters.clubNumber = canonicalClubNumber(clubNumber) ?? clubNumber;
  const officerRole = read(input, "officerRole");
  if (officerRole) filters.officerRole = officerRole;
  const roundId = read(input, "roundId");
  if (roundId) filters.roundId = roundId;
  if (status && (REPORT_STATUSES as readonly string[]).includes(status)) {
    filters.status = status as CourseProgressStatus;
  }

  return { filters, page: parsePage(read(input, "page")) };
}

export function parsePage(value: string | undefined | null): number {
  if (!value || !/^\d{1,9}$/.test(value)) return 1;
  return Math.max(1, Number(value));
}

/** The query string for a set of filters (and page), as the reports API reads it. */
export function reportQueryString(
  filters: ReportFilters,
  extra: Record<string, string | number | undefined> = {},
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...extra })) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return params.toString();
}

export type Pagination = {
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
  offset: number;
  /** 1-based position of the first and last row on this page; 0 when there are none. */
  from: number;
  to: number;
};

/** Page maths. A page past the end is moved back to the last page. */
export function paginate(total: number, page: number, pageSize = REPORT_PAGE_SIZE): Pagination {
  const size = Math.max(1, Math.floor(pageSize));
  const count = Math.max(0, Math.floor(total));
  const pageCount = Math.max(1, Math.ceil(count / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const offset = (current - 1) * size;
  return {
    page: current,
    pageSize: size,
    pageCount,
    total: count,
    offset,
    from: count === 0 ? 0 : offset + 1,
    to: Math.min(count, offset + size),
  };
}

/**
 * One lesson's percent exactly as the report's SQL computes it, written out step by step so the
 * tests can hold it against getLessonPercent in src/lib/courses.ts.
 *
 * READING and QUIZ lessons: 100 when LessonProgress.completed (marked read; passed), else 0.
 *
 * VIDEO lessons:
 *
 *   x = playedSeconds::float8 / durationSeconds::float8 * 100   (same IEEE double operations)
 *   round(x) = floor(x) + (x - floor(x) >= 0.5 ? 1 : 0)        (JavaScript's Math.round:
 *                                                                halves go up, not to even)
 *   percent = least(100, round(x)), or 0 when durationSeconds is 0
 *
 * Postgres' own round(float8) rounds halves to even, which is why the SQL spells this out.
 */
export function sqlLessonPercent(
  type: LessonType,
  playedSeconds: number,
  durationSeconds: number,
  completed = false,
): number {
  if (type !== "VIDEO") return completed ? 100 : 0;
  if (durationSeconds === 0) return 0;
  const x = (playedSeconds / durationSeconds) * 100;
  const floor = Math.floor(x);
  return Math.min(100, floor + (x - floor >= 0.5 ? 1 : 0));
}

/**
 * The course percent from the SQL's per-learner aggregate: the sum of the lesson percents over
 * the course's required lessons and how many there are. Same last step as computeCoursePercent.
 */
export function coursePercentFromTotals(lessonPercentSum: number, requiredLessons: number): number {
  if (requiredLessons <= 0) return 0;
  return Math.round(lessonPercentSum / requiredLessons);
}

/** A row as getReportData's SQL returns it. */
export type ReportDbRow = {
  progressId: string;
  userId: string;
  name: string;
  email: string;
  memberNumber: string;
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  officerRole: string | null;
  /** Absent in rows from before 6.9's column (and in older test fixtures). */
  additionalOfficerRoles?: string[] | null;
  courseId: string;
  courseTitle: string;
  status: CourseProgressStatus;
  enrolledAt: Date;
  lastActivity: Date;
  completedAt: Date | null;
  lessonPercentSum: number;
  requiredLessons: number;
  timesCompleted: number;
  lastCompletedAt: Date | null;
  /**
   * The completion the row shows (the latest, or the latest in the round filtered on), with the
   * club and roles it was earned under. Absent when there's none (and in older test fixtures).
   */
  shownCompletedAt?: Date | null;
  completionClubNumber?: string | null;
  completionClubName?: string | null;
  completionDistrict?: string | null;
  completionOfficerRole?: string | null;
  completionAdditionalOfficerRoles?: string[] | null;
};

export type ReportRow = {
  progressId: string;
  userId: string;
  name: string;
  email: string;
  memberNumber: string;
  clubNumber: string;
  clubName: string;
  district: string;
  /** Every role they hold: "Club Secretary + Club Treasurer". */
  officerRole: string;
  courseId: string;
  courseTitle: string;
  status: CourseProgressStatus;
  statusLabel: string;
  percent: number;
  lastActivity: string;
  /** When the current attempt was completed, else the latest recorded completion, else null. */
  completedAt: string | null;
  /** Completions on record (CourseCompletion), across training rounds. */
  timesCompleted: number;
  /** The training round `completedAt` fell in, by the district's time zone; null outside one. */
  completedRound: string | null;
  /** The club and role are the ones the completion was earned under, not today's profile. */
  fromCompletion: boolean;
};

export type ReportRowContext = {
  /** Filtered on a round: the row shows the completion in it. */
  byRound?: boolean;
  /** The training round's name a completion fell in (by the district's time zone), or null. */
  roundOf?: (completedAt: Date) => string | null;
};

/**
 * One report row. Completed rows, and every row of a round-filtered report, show the club and
 * roles from the completion they show (backlog 8.7): someone who finished as Club Secretary and
 * is now VP Education counted as Club Secretary. Other rows show the current profile.
 */
export function toReportRow(row: ReportDbRow, context: ReportRowContext = {}): ReportRow {
  const shown = row.shownCompletedAt ?? null;
  const completedAt = context.byRound ? shown : (row.completedAt ?? row.lastCompletedAt ?? null);
  const fromCompletion = Boolean(shown) && (context.byRound || row.status === "COMPLETED");
  const place = fromCompletion
    ? {
        clubNumber: row.completionClubNumber ?? null,
        clubName: row.completionClubName ?? null,
        district: row.completionDistrict ?? null,
        officerRole: row.completionOfficerRole ?? null,
        additionalOfficerRoles: row.completionAdditionalOfficerRoles ?? [],
      }
    : row;
  const completedRound =
    completedAt && context.roundOf ? context.roundOf(new Date(completedAt)) : null;
  return {
    progressId: row.progressId,
    userId: row.userId,
    name: row.name,
    email: row.email,
    memberNumber: row.memberNumber,
    clubNumber: place.clubNumber ?? "",
    clubName: place.clubName ?? "",
    district: place.district ?? "",
    officerRole: formatOfficerRoles(place),
    courseId: row.courseId,
    courseTitle: row.courseTitle,
    status: row.status,
    statusLabel: formatStatus(row.status),
    // Completed stays completed: lessons added afterwards don't lower a finished learner's percent.
    percent: row.completedAt
      ? 100
      : coursePercentFromTotals(Number(row.lessonPercentSum), Number(row.requiredLessons)),
    lastActivity: new Date(row.lastActivity).toISOString(),
    completedAt: completedAt ? new Date(completedAt).toISOString() : null,
    timesCompleted: Number(row.timesCompleted),
    completedRound,
    fromCompletion,
  };
}

const REPORT_DATE = new Map<string, Intl.DateTimeFormat>();

/** "10 Jul 2026" in the district's time zone, as the rest of the app writes dates; "—" for none. */
export function formatReportDate(value: string | null, timeZone = "UTC") {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  let format = REPORT_DATE.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    });
    REPORT_DATE.set(timeZone, format);
  }
  return format.format(date);
}

export const REPORT_CSV_HEADERS = [
  "Name",
  "Member number",
  "Email",
  "Club number",
  "Club name",
  "District",
  "Officer role",
  "Course",
  "Status",
  "Percent",
  "Last activity",
  "Completed at",
  "Round",
  "Times completed",
] as const;

export function reportCsvValues(row: ReportRow): CsvValue[] {
  return [
    row.name,
    row.memberNumber,
    row.email,
    row.clubNumber,
    row.clubName,
    row.district,
    row.officerRole,
    row.courseTitle,
    row.statusLabel,
    row.percent,
    row.lastActivity,
    row.completedAt ?? "",
    row.completedRound ?? "",
    row.timesCompleted,
  ];
}

/** Keyset cursor for walking the whole report in order (the CSV export). */
export type ReportCursor = { name: string; userId: string; courseTitle: string; courseId: string };

export function cursorAfter(row: Pick<ReportRow, "name" | "userId" | "courseTitle" | "courseId">) {
  return {
    name: row.name,
    userId: row.userId,
    courseTitle: row.courseTitle,
    courseId: row.courseId,
  } satisfies ReportCursor;
}
