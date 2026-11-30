/**
 * Club follow-up (backlog 7.2): short notes leaders keep on a club ("AD called Tuesday, President
 * away until the 10th") and the reminders sent to it, as one history, so Area and Division
 * Directors and admins don't double-message officers.
 *
 * - Notes are per club; the round they were written in is kept for context, and every round's
 *   notes show, newest first.
 * - Admins and leaders whose scope includes the club may read and add notes; authors may delete
 *   their own, admins any. The routes decide who's who; nothing here checks a session.
 * - Notes are free text from leaders: shown as plain text only, and never to learners (My club
 *   doesn't load them).
 *
 * The rules are pure (and unit-tested); prisma is imported where it's used.
 */

import { z } from "zod";

import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { shortName } from "@/lib/club-reminders";
import {
  type ClubVisitRow,
  canChangeClubVisit,
  loadClubVisits,
  visitEntryText,
  visitRoundFor,
} from "@/lib/club-visits";
import { canonicalClubNumber } from "@/lib/clubs";
import { dateKey } from "@/lib/training-rounds";

/** Longest note, in characters. */
export const CLUB_NOTE_MAX_LENGTH = 280;

/** How many history entries a club shows before "Show all". */
export const CLUB_TIMELINE_SHOWN = 5;

/** Longest stretch of a note the audit log keeps. */
const AUDIT_EXCERPT_LENGTH = 60;

export const clubNoteInputSchema = z.object({
  clubNumber: z.string().trim().min(1).max(20),
  roundId: z.string().trim().min(1).max(100).nullish(),
  body: z
    .string()
    .max(CLUB_NOTE_MAX_LENGTH * 2)
    .transform((body) => cleanNoteBody(body))
    .pipe(
      z
        .string()
        .min(1, "Write the note first.")
        .max(CLUB_NOTE_MAX_LENGTH, `Keep notes to ${CLUB_NOTE_MAX_LENGTH} characters.`),
    ),
});

export const clubNoteDeleteSchema = z.object({
  id: z.string().trim().min(1).max(100),
  roundId: z.string().trim().min(1).max(100).nullish(),
});

/** Control characters other than line breaks and tabs are dropped; runs of blank lines folded. */
export function cleanNoteBody(body: string): string {
  return (
    body
      // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

export type ClubViewer = { id: string; isAdmin: boolean };

/** Authors may delete their own notes, admins any. */
export function canDeleteClubNote(note: { authorId: string | null }, viewer: ClubViewer): boolean {
  return viewer.isAdmin || (note.authorId !== null && note.authorId === viewer.id);
}

/** The first line of a note, cut to `max` characters with an ellipsis. */
export function noteExcerpt(body: string, max = 80): string {
  const line = body.trim().split("\n")[0]?.trim() ?? "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

export type ClubNoteRow = {
  id: string;
  clubNumber: string;
  roundId: string | null;
  body: string;
  authorId: string | null;
  authorName: string;
  createdAt: Date;
};

export type ClubReminderRow = {
  id: string;
  clubNumber: string;
  roundId: string | null;
  sentByName: string;
  recipients: number;
  createdAt: Date;
};

/** One entry of a club's follow-up history, ready to show (and to pass to the browser). */
export type TimelineEntry = {
  kind: "note" | "reminder" | "visit";
  id: string;
  /** ISO time, for ordering and <time dateTime>. */
  at: string;
  /** "27 Nov 2026". */
  dateLabel: string;
  /** "Rajesh N." */
  author: string;
  /** The note's text, "Reminder email sent to 2 officers" or "Club visit on 12 Nov 2026 · …". */
  text: string;
  /** A visit's note on what the visitor found. */
  detail?: string | null;
  /** A visit's report: whether it went to Toastmasters. */
  reportSent?: boolean;
  /** When the follow-up happened, if not when it was written: a visit's day (ISO). */
  happenedAt?: string;
  /** The training round of a note or reminder; the visit round of a visit. */
  roundName: string | null;
  /** Notes and visits: the viewer is the author or an admin (visits may also be updated). */
  canDelete: boolean;
};

function dateLabel(when: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(when);
}

/** "Reminder email sent to 2 officers". */
export function reminderEntryText(recipients: number): string {
  return `Reminder email sent to ${recipients} officer${recipients === 1 ? "" : "s"}`;
}

/**
 * A club's notes, reminders and visits as one history, newest first (by when each was written).
 * Notes and visits the viewer may delete say so; reminders can't be deleted. `roundNames` names
 * the training round each note or reminder was written in; a visit shows its visit round.
 */
export function buildClubTimeline(input: {
  notes: ClubNoteRow[];
  reminders: ClubReminderRow[];
  visits?: ClubVisitRow[];
  roundNames: Map<string, string>;
  viewer: ClubViewer;
  timeZone?: string;
}): TimelineEntry[] {
  const timeZone = input.timeZone ?? "UTC";
  const round = (id: string | null) => (id ? (input.roundNames.get(id) ?? null) : null);
  const entries: (TimelineEntry & { when: number })[] = [
    ...input.notes.map((note) => ({
      kind: "note" as const,
      id: note.id,
      when: note.createdAt.getTime(),
      at: note.createdAt.toISOString(),
      dateLabel: dateLabel(note.createdAt, timeZone),
      author: shortName(note.authorName),
      text: note.body,
      roundName: round(note.roundId),
      canDelete: canDeleteClubNote(note, input.viewer),
    })),
    ...input.reminders.map((reminder) => ({
      kind: "reminder" as const,
      id: reminder.id,
      when: reminder.createdAt.getTime(),
      at: reminder.createdAt.toISOString(),
      dateLabel: dateLabel(reminder.createdAt, timeZone),
      author: shortName(reminder.sentByName),
      text: reminderEntryText(reminder.recipients),
      roundName: round(reminder.roundId),
      canDelete: false,
    })),
    ...(input.visits ?? []).map((visit) => ({
      kind: "visit" as const,
      id: visit.id,
      when: visit.createdAt.getTime(),
      at: visit.createdAt.toISOString(),
      dateLabel: dateLabel(visit.createdAt, timeZone),
      author: shortName(visit.authorName),
      text: visitEntryText(visit),
      detail: visit.note,
      reportSent: visit.reportSent,
      happenedAt: visit.visitedOn.toISOString(),
      roundName: visitRoundFor(dateKey(visit.visitedOn))?.name ?? null,
      canDelete: canChangeClubVisit(visit, input.viewer),
    })),
  ];
  return entries
    .sort((a, b) => b.when - a.when || b.id.localeCompare(a.id))
    .map(({ when: _when, ...entry }) => entry);
}

/** The audit entry's text: the club and the start of the note, not all of a long one. */
export function clubNoteAuditSummary(input: {
  added: boolean;
  club: { clubNumber: string; clubName?: string | null };
  body: string;
}): string {
  const club = input.club.clubName?.trim()
    ? `${input.club.clubName.trim()} (#${input.club.clubNumber})`
    : `club #${input.club.clubNumber}`;
  const excerpt = noteExcerpt(input.body.replace(/\s+/g, " "), AUDIT_EXCERPT_LENGTH);
  return `${input.added ? "Added a note on" : "Deleted a note on"} ${club}: "${excerpt}"`;
}

// --- Database --------------------------------------------------------------------------------

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** Each club's follow-up history (notes, reminders and visits, every round), newest first. */
export async function loadClubTimelines(
  clubNumbers: string[],
  viewer: ClubViewer,
  timeZone = "UTC",
): Promise<Map<string, TimelineEntry[]>> {
  const wanted = [...new Set(clubNumbers.map((value) => canonicalClubNumber(value)))].filter(
    (value): value is string => Boolean(value),
  );
  const timelines = new Map<string, TimelineEntry[]>();
  if (wanted.length === 0) return timelines;

  const prisma = await db();
  const [notes, reminders, visits] = await Promise.all([
    prisma.clubNote.findMany({
      where: { clubNumber: { in: wanted } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        clubNumber: true,
        roundId: true,
        body: true,
        authorId: true,
        authorName: true,
        createdAt: true,
      },
    }),
    prisma.clubReminder.findMany({
      where: { clubNumber: { in: wanted } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        clubNumber: true,
        roundId: true,
        sentByName: true,
        recipients: true,
        createdAt: true,
      },
    }),
    loadClubVisits(wanted),
  ]);
  const roundIds = [
    ...new Set([...notes, ...reminders].flatMap((item) => (item.roundId ? [item.roundId] : []))),
  ];
  const rounds = roundIds.length
    ? await prisma.trainingRound.findMany({
        where: { id: { in: roundIds } },
        select: { id: true, name: true },
      })
    : [];
  const roundNames = new Map(rounds.map((round) => [round.id, round.name]));

  for (const clubNumber of wanted) {
    const entries = buildClubTimeline({
      notes: notes.filter((note) => note.clubNumber === clubNumber),
      reminders: reminders.filter((reminder) => reminder.clubNumber === clubNumber),
      visits: visits.filter((visit) => visit.clubNumber === clubNumber),
      roundNames,
      viewer,
      timeZone,
    });
    if (entries.length) timelines.set(clubNumber, entries);
  }
  return timelines;
}

/**
 * Adds a note (and its audit entry) for a club the caller has decided `author` may write on.
 * Null when the author's account is gone.
 */
export async function addClubNote(input: {
  club: { clubNumber: string; clubName?: string | null };
  roundId: string | null;
  body: string;
  author: { id: string };
}) {
  const prisma = await db();
  return prisma.$transaction(async (tx) => {
    const author = await findActor(tx, input.author.id);
    if (!author) return null;
    const body = cleanNoteBody(input.body);
    const note = await tx.clubNote.create({
      data: {
        clubNumber: input.club.clubNumber,
        roundId: input.roundId,
        body,
        authorId: author.id,
        authorName: author.name?.trim() || author.email,
      },
    });
    await recordAudit(tx, {
      actor: author,
      action: AUDIT_ACTIONS.clubNoteAdd,
      summary: clubNoteAuditSummary({ added: true, club: input.club, body }),
    });
    return note;
  });
}

/** A club's name from TLI's own records (a profile), for audit entries; null when unknown. */
export async function knownClubName(clubNumber: string): Promise<string | null> {
  const prisma = await db();
  const user = await prisma.user.findFirst({
    where: { clubNumber, clubName: { not: null } },
    orderBy: { updatedAt: "desc" },
    select: { clubName: true },
  });
  return user?.clubName?.trim() || null;
}

/** The note, for the routes to check who may delete it. */
export async function findClubNote(id: string): Promise<ClubNoteRow | null> {
  const prisma = await db();
  return prisma.clubNote.findUnique({
    where: { id },
    select: {
      id: true,
      clubNumber: true,
      roundId: true,
      body: true,
      authorId: true,
      authorName: true,
      createdAt: true,
    },
  });
}

/** Deletes a note the caller has decided `actor` may delete, with its audit entry. */
export async function deleteClubNote(input: {
  note: ClubNoteRow;
  clubName?: string | null;
  actor: { id: string };
}): Promise<boolean> {
  const prisma = await db();
  return prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, input.actor.id);
    if (!actor) return false;
    const { count } = await tx.clubNote.deleteMany({ where: { id: input.note.id } });
    if (count === 0) return false;
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.clubNoteDelete,
      summary: clubNoteAuditSummary({
        added: false,
        club: { clubNumber: input.note.clubNumber, clubName: input.clubName },
        body: input.note.body,
      }),
    });
    return true;
  });
}
