/**
 * Club visits by Area Directors (backlog 8.3). Distinguished Area needs Club Visit Reports for at
 * least 75% of the area's clubs in each of Toastmasters' two visit rounds: the first from 1 July
 * to 30 November, the second from 1 December to 31 May. A visit counts for the round its date
 * falls in; June, after the second round's deadline, is in neither.
 *
 * Those visit rounds aren't TLI's officer-training rounds. The leader page shows the visit round
 * today is in while the training round it shows is open, else the one holding that round's last
 * day (Jun–Aug: the first, Dec–Feb: the second).
 *
 * Who may record a visit is the routes' business (leaders whose scope includes the club); here the
 * author or an admin may change or delete it.
 *
 * The rules are pure (and unit-tested); prisma is imported where it's used.
 */

import { z } from "zod";

import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
// club-notes imports this module for the history; only functions are used from it here.
import { type ClubViewer, cleanNoteBody, noteExcerpt } from "@/lib/club-notes";
import { canonicalClubNumber } from "@/lib/clubs";
import { dateKey, parseDateKey } from "@/lib/training-rounds";

/** Distinguished Area: Club Visit Reports for at least this share of the area's clubs. */
export const DISTINGUISHED_AREA_VISIT_SHARE = 0.75;

/** Longest note on a visit, in characters (the same as a club note). */
export const CLUB_VISIT_NOTE_MAX_LENGTH = 280;

/** How far back a visit may be dated, in days: a visit round is at most six months. */
export const CLUB_VISIT_MAX_AGE_DAYS = 400;

export type VisitRound = {
  /** "2026-27-first". */
  key: string;
  which: "first" | "second";
  /** First and last day, "YYYY-MM-DD", inclusive. */
  startsOn: string;
  endsOn: string;
  /** "First-round visits 2026–27". */
  name: string;
  /** "1 Jul–30 Nov 2026" or "1 Dec 2026–31 May 2027". */
  dates: string;
};

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const SHORT_YEAR = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function day(key: string) {
  return new Date(`${key}T00:00:00Z`);
}

function visitRound(which: "first" | "second", startYear: number): VisitRound {
  const years = `${startYear}–${String((startYear + 1) % 100).padStart(2, "0")}`;
  const startsOn = which === "first" ? `${startYear}-07-01` : `${startYear}-12-01`;
  const endsOn = which === "first" ? `${startYear}-11-30` : `${startYear + 1}-05-31`;
  const dates =
    which === "first"
      ? `${SHORT.format(day(startsOn))}–${SHORT_YEAR.format(day(endsOn))}`
      : `${SHORT_YEAR.format(day(startsOn))}–${SHORT_YEAR.format(day(endsOn))}`;
  return {
    key: `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}-${which}`,
    which,
    startsOn,
    endsOn,
    name: `${which === "first" ? "First" : "Second"}-round visits ${years}`,
    dates,
  };
}

/** The visit round a calendar day ("YYYY-MM-DD") falls in; null in June. */
export function visitRoundFor(dayKey: string): VisitRound | null {
  const year = Number(dayKey.slice(0, 4));
  const month = Number(dayKey.slice(5, 7));
  if (!year || !month) return null;
  if (month >= 7 && month <= 11) return visitRound("first", year);
  if (month === 12) return visitRound("second", year);
  if (month <= 5) return visitRound("second", year - 1);
  return null;
}

/**
 * The visit round to show beside a training round: while the training round is open, the one
 * today is in (Round 2 opens on 27 November, but visits that week still count for the first
 * round); otherwise the one holding its last day, else its first.
 */
export function visitRoundForTrainingRound(
  round: { startsOn: Date; endsOn: Date },
  today?: string,
): VisitRound | null {
  const open = today && dateKey(round.startsOn) <= today && today <= dateKey(round.endsOn);
  return (
    (open ? visitRoundFor(today) : null) ??
    visitRoundFor(dateKey(round.endsOn)) ??
    visitRoundFor(dateKey(round.startsOn))
  );
}

/** Visit reports Distinguished Area needs for an area of `clubs` clubs: 4 of 5, 5 of 6. */
export function visitsNeeded(clubs: number): number {
  return Math.ceil(Math.max(0, clubs) * DISTINGUISHED_AREA_VISIT_SHARE);
}

export type ClubVisitRow = {
  id: string;
  clubNumber: string;
  visitedOn: Date;
  reportSent: boolean;
  note: string | null;
  authorId: string | null;
  authorName: string;
  createdAt: Date;
};

/** A club's visit in a visit round, for its card: the latest, and whether any report went in. */
export type ClubVisitStatus = {
  /** "12 Nov 2026". */
  visitedOn: string;
  reportSent: boolean;
  visits: number;
};

/** "12 Nov 2026": a visit's calendar date. */
export function formatVisitDate(date: Date): string {
  return SHORT_YEAR.format(date);
}

function inRound(visit: Pick<ClubVisitRow, "visitedOn">, round: VisitRound) {
  const key = dateKey(visit.visitedOn);
  return round.startsOn <= key && key <= round.endsOn;
}

/** Each club's visits in the round, by canonical club number. */
export function clubVisitStatuses(
  visits: Pick<ClubVisitRow, "clubNumber" | "visitedOn" | "reportSent">[],
  round: VisitRound,
): Map<string, ClubVisitStatus> {
  const byClub = new Map<string, ClubVisitStatus & { latest: number }>();
  for (const visit of visits) {
    if (!inRound(visit, round)) continue;
    const clubNumber = canonicalClubNumber(visit.clubNumber) ?? visit.clubNumber;
    const when = visit.visitedOn.getTime();
    const current = byClub.get(clubNumber);
    if (!current) {
      byClub.set(clubNumber, {
        visitedOn: formatVisitDate(visit.visitedOn),
        reportSent: visit.reportSent,
        visits: 1,
        latest: when,
      });
      continue;
    }
    current.visits += 1;
    current.reportSent ||= visit.reportSent;
    if (when > current.latest) {
      current.latest = when;
      current.visitedOn = formatVisitDate(visit.visitedOn);
    }
  }
  return new Map(
    [...byClub].map(([clubNumber, { latest: _latest, ...status }]) => [clubNumber, status]),
  );
}

export type VisitSummary = {
  clubs: number;
  visited: number;
  reported: number;
  needed: number;
};

/** How many of these clubs were visited (and reported) in the round, and how many are needed. */
export function summarizeVisits(
  clubNumbers: string[],
  statuses: Map<string, ClubVisitStatus>,
): VisitSummary {
  const clubs = [...new Set(clubNumbers)];
  const visited = clubs.filter((club) => statuses.has(club));
  return {
    clubs: clubs.length,
    visited: visited.length,
    reported: visited.filter((club) => statuses.get(club)?.reportSent).length,
    needed: visitsNeeded(clubs.length),
  };
}

/** "Visits: 2 of 5 this round, 4 needed for Distinguished Area". */
export function visitSummaryText(summary: VisitSummary): string {
  const base = `Visits: ${summary.visited} of ${summary.clubs} this round`;
  if (summary.clubs === 0) return base;
  return summary.visited >= summary.needed
    ? `${base}, enough for Distinguished Area`
    : `${base}, ${summary.needed} needed for Distinguished Area`;
}

/** "1 report sent to Toastmasters" (or "No reports sent to Toastmasters yet"). */
export function reportsSentText(reported: number): string {
  if (reported === 0) return "No reports sent to Toastmasters yet";
  return `${reported} report${reported === 1 ? "" : "s"} sent to Toastmasters`;
}

/** "Club visit on 12 Nov 2026 · Report sent to Toastmasters". */
export function visitEntryText(visit: Pick<ClubVisitRow, "visitedOn" | "reportSent">): string {
  return `Club visit on ${formatVisitDate(visit.visitedOn)} · ${
    visit.reportSent ? "Report sent to Toastmasters" : "Report not sent yet"
  }`;
}

/** Authors may change or delete their own visits, admins any. */
export function canChangeClubVisit(
  visit: Pick<ClubVisitRow, "authorId">,
  viewer: ClubViewer,
): boolean {
  return viewer.isAdmin || (visit.authorId !== null && visit.authorId === viewer.id);
}

/**
 * Whether a visit date may be recorded: a real day, not after today and not more than
 * CLUB_VISIT_MAX_AGE_DAYS ago. `today` is "YYYY-MM-DD" in the district's time zone.
 */
export function visitDateProblem(value: string, today: string): string | null {
  const date = parseDateKey(value);
  if (!date) return "Choose the day of the visit.";
  if (value > today) return "The visit can't be in the future.";
  const oldest = parseDateKey(today);
  if (oldest && oldest.getTime() - date.getTime() > CLUB_VISIT_MAX_AGE_DAYS * 86_400_000) {
    return "That's more than a year ago.";
  }
  return null;
}

const noteField = z
  .string()
  .max(CLUB_VISIT_NOTE_MAX_LENGTH * 2)
  .transform((body) => cleanNoteBody(body))
  .pipe(
    z
      .string()
      .max(CLUB_VISIT_NOTE_MAX_LENGTH, `Keep notes to ${CLUB_VISIT_NOTE_MAX_LENGTH} characters.`),
  );

export const clubVisitInputSchema = z.object({
  clubNumber: z.string().trim().min(1).max(20),
  /** The training round the leader page is showing, for the scope check. */
  roundId: z.string().trim().min(1).max(100).nullish(),
  visitedOn: z.string().trim().max(10),
  reportSent: z.boolean().default(false),
  note: noteField.nullish(),
});

export const clubVisitUpdateSchema = z.object({
  id: z.string().trim().min(1).max(100),
  roundId: z.string().trim().min(1).max(100).nullish(),
  reportSent: z.boolean(),
});

export const clubVisitDeleteSchema = z.object({
  id: z.string().trim().min(1).max(100),
  roundId: z.string().trim().min(1).max(100).nullish(),
});

/** The audit entry's text. */
export function clubVisitAuditSummary(input: {
  change: "added" | "report" | "deleted";
  club: { clubNumber: string; clubName?: string | null };
  visit: Pick<ClubVisitRow, "visitedOn" | "reportSent" | "note">;
}): string {
  const club = input.club.clubName?.trim()
    ? `${input.club.clubName.trim()} (#${input.club.clubNumber})`
    : `club #${input.club.clubNumber}`;
  const date = formatVisitDate(input.visit.visitedOn);
  if (input.change === "report") {
    return `Marked the ${date} visit to ${club} as ${
      input.visit.reportSent ? "reported to Toastmasters" : "not reported yet"
    }`;
  }
  if (input.change === "deleted") return `Deleted the ${date} visit to ${club}`;
  const note = input.visit.note
    ? `: "${noteExcerpt(input.visit.note.replace(/\s+/g, " "), 60)}"`
    : "";
  return `Recorded a visit to ${club} on ${date}${input.visit.reportSent ? " (report sent)" : ""}${note}`;
}

// --- Database --------------------------------------------------------------------------------

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

const VISIT_SELECT = {
  id: true,
  clubNumber: true,
  visitedOn: true,
  reportSent: true,
  note: true,
  authorId: true,
  authorName: true,
  createdAt: true,
} as const;

/** Every visit to these clubs, newest first. */
export async function loadClubVisits(clubNumbers: string[]): Promise<ClubVisitRow[]> {
  const wanted = [...new Set(clubNumbers.map((value) => canonicalClubNumber(value)))].filter(
    (value): value is string => Boolean(value),
  );
  if (wanted.length === 0) return [];
  const prisma = await db();
  return prisma.clubVisit.findMany({
    where: { clubNumber: { in: wanted } },
    orderBy: [{ visitedOn: "desc" }, { createdAt: "desc" }],
    select: VISIT_SELECT,
  });
}

export async function findClubVisit(id: string): Promise<ClubVisitRow | null> {
  const prisma = await db();
  return prisma.clubVisit.findUnique({ where: { id }, select: VISIT_SELECT });
}

/** Records a visit (and its audit entry). Null when the author's account is gone. */
export async function addClubVisit(input: {
  club: { clubNumber: string; clubName?: string | null };
  visitedOn: Date;
  reportSent: boolean;
  note: string | null;
  author: { id: string };
}) {
  const prisma = await db();
  return prisma.$transaction(async (tx) => {
    const author = await findActor(tx, input.author.id);
    if (!author) return null;
    const note = input.note ? cleanNoteBody(input.note) || null : null;
    const visit = await tx.clubVisit.create({
      data: {
        clubNumber: input.club.clubNumber,
        visitedOn: input.visitedOn,
        reportSent: input.reportSent,
        note,
        authorId: author.id,
        authorName: author.name?.trim() || author.email,
      },
    });
    await recordAudit(tx, {
      actor: author,
      action: AUDIT_ACTIONS.clubVisitAdd,
      summary: clubVisitAuditSummary({ change: "added", club: input.club, visit }),
    });
    return visit;
  });
}

/** Marks whether the visit's report went to Toastmasters. False when the visit or actor is gone. */
export async function setClubVisitReported(input: {
  visit: ClubVisitRow;
  reportSent: boolean;
  clubName?: string | null;
  actor: { id: string };
}): Promise<boolean> {
  const prisma = await db();
  return prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, input.actor.id);
    if (!actor) return false;
    const { count } = await tx.clubVisit.updateMany({
      where: { id: input.visit.id },
      data: { reportSent: input.reportSent },
    });
    if (count === 0) return false;
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.clubVisitUpdate,
      summary: clubVisitAuditSummary({
        change: "report",
        club: { clubNumber: input.visit.clubNumber, clubName: input.clubName },
        visit: { ...input.visit, reportSent: input.reportSent },
      }),
    });
    return true;
  });
}

/** Deletes a visit (and writes its audit entry). False when the visit or actor is gone. */
export async function deleteClubVisit(input: {
  visit: ClubVisitRow;
  clubName?: string | null;
  actor: { id: string };
}): Promise<boolean> {
  const prisma = await db();
  return prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, input.actor.id);
    if (!actor) return false;
    const { count } = await tx.clubVisit.deleteMany({ where: { id: input.visit.id } });
    if (count === 0) return false;
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.clubVisitDelete,
      summary: clubVisitAuditSummary({
        change: "deleted",
        club: { clubNumber: input.visit.clubNumber, clubName: input.clubName },
        visit: input.visit,
      }),
    });
    return true;
  });
}

/**
 * The visit round to show beside a training round and each club's visit in it: what the leader
 * page and its CSV both use (backlogs 8.3, 9.5). `today` is "YYYY-MM-DD" in the district's time
 * zone.
 */
export async function loadVisitStatuses(
  clubNumbers: string[],
  round: { startsOn: Date; endsOn: Date },
  today: string,
): Promise<{ visitRound: VisitRound | null; statuses: Map<string, ClubVisitStatus> }> {
  const visitRound = visitRoundForTrainingRound(round, today);
  if (!visitRound) return { visitRound, statuses: new Map() };
  return { visitRound, statuses: clubVisitStatuses(await loadClubVisits(clubNumbers), visitRound) };
}
