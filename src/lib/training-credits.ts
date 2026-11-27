/**
 * Training credits: officer training done outside TLI's courses (at a TLI event in person, say)
 * that an admin records for a round, so the officer doesn't have to redo the videos.
 *
 * - A credit counts exactly like an officer-training CourseCompletion in its round, for the club
 *   and role recorded on it (loadRoundCredits feeds the Clubs report, the leader view and club
 *   reminders through loadClubStatus). It's shown as "in person" wherever it appears.
 * - One credit per person per round. Granting, removing and importing an attendance list are
 *   audited.
 * - An attendance list is a CSV (or a pasted list) of member numbers and/or emails. It is matched
 *   against registered users in a preview first; confirming creates the credits in one
 *   transaction with one audit entry. People who aren't registered on TLI are listed so the admin
 *   can follow up; they can't be credited until they register.
 *
 * The parsing and matching rules are pure and unit-tested; prisma is imported where it's used.
 */

import { z } from "zod";

import { canonicalClubNumber } from "@/lib/clubs";
import {
  CLUB_OFFICER_ROLES,
  clubOfficerRole,
  dateKey,
  parseDateKey,
  type ReportCompletion,
  type RoundDates,
} from "@/lib/training-rounds";

export const TRAINING_CREDIT_SOURCES = ["MANUAL", "ATTENDANCE_LIST"] as const;
export type TrainingCreditSource = (typeof TRAINING_CREDIT_SOURCES)[number];

export const REASON_MIN_LENGTH = 3;
export const REASON_MAX_LENGTH = 200;

/** Largest attendance list accepted, in characters, and in rows. */
export const ATTENDANCE_MAX_CHARS = 200_000;
export const ATTENDANCE_MAX_ROWS = 2000;

// --- Validation ------------------------------------------------------------------------------

/** The body of POST /api/admin/users/:id/training-credits. */
export const creditInputSchema = z.object({
  roundId: z.string().min(1, "Choose a round.").max(100),
  clubNumber: z.string().max(40),
  officerRole: z.string().max(100),
  reason: z.string().max(1000),
  /** "YYYY-MM-DD", or empty. */
  trainedOn: z.string().max(20).optional().nullable(),
});

export type CreditInput = z.infer<typeof creditInputSchema>;

/** The body of POST /api/admin/training-credits/attendance. */
export const attendanceInputSchema = z.object({
  roundId: z.string().min(1, "Choose a round.").max(100),
  reason: z.string().max(1000),
  trainedOn: z.string().max(20).optional().nullable(),
  text: z
    .string()
    .min(1, "Paste the attendance list or choose a CSV file.")
    .max(
      ATTENDANCE_MAX_CHARS,
      `The list is too long. Split it into files of at most ${ATTENDANCE_MAX_CHARS / 1000} KB.`,
    ),
  /** False (or absent) previews; true creates the credits. */
  confirm: z.boolean().optional(),
});

export type AttendanceInput = z.infer<typeof attendanceInputSchema>;

type Fail = { ok: false; error: string };

/** The reason, trimmed and checked. */
export function validateReason(value: string): { ok: true; reason: string } | Fail {
  const reason = value.replace(/\s+/g, " ").trim();
  if (reason.length < REASON_MIN_LENGTH) {
    return {
      ok: false,
      error:
        "Give a reason, such as where and when they were trained: “Attended TLI Durban, 12 Oct”.",
    };
  }
  if (reason.length > REASON_MAX_LENGTH) {
    return { ok: false, error: `Keep the reason to ${REASON_MAX_LENGTH} characters or fewer.` };
  }
  return { ok: true, reason };
}

/** The training day: empty is fine; otherwise a date within the round. */
export function validateTrainedOn(
  value: string | null | undefined,
  round: Pick<RoundDates, "startsOn" | "endsOn" | "name">,
): { ok: true; trainedOn: Date | null } | Fail {
  const text = value?.trim() ?? "";
  if (!text) return { ok: true, trainedOn: null };
  const date = parseDateKey(text);
  if (!date) return { ok: false, error: "The training date isn't a date." };
  if (date < round.startsOn || date > round.endsOn) {
    return {
      ok: false,
      error: `The training date must be within “${round.name}” (${dateKey(round.startsOn)} to ${dateKey(round.endsOn)}).`,
    };
  }
  return { ok: true, trainedOn: date };
}

/** A manual credit's fields, checked: reason, a club officer role, a club number, the date. */
export function validateCreditInput(
  input: Pick<CreditInput, "clubNumber" | "officerRole" | "reason" | "trainedOn">,
  round: Pick<RoundDates, "startsOn" | "endsOn" | "name">,
):
  | {
      ok: true;
      value: { clubNumber: string; officerRole: string; reason: string; trainedOn: Date | null };
    }
  | Fail {
  const clubNumber = canonicalClubNumber(input.clubNumber);
  if (!clubNumber)
    return { ok: false, error: "Give the club number, digits only, for example 9682." };
  const officerRole = clubOfficerRole(input.officerRole);
  if (!officerRole) {
    return { ok: false, error: `Choose a club officer role: ${CLUB_OFFICER_ROLES.join(", ")}.` };
  }
  const reason = validateReason(input.reason);
  if (!reason.ok) return reason;
  const trainedOn = validateTrainedOn(input.trainedOn, round);
  if (!trainedOn.ok) return trainedOn;
  return {
    ok: true,
    value: { clubNumber, officerRole, reason: reason.reason, trainedOn: trainedOn.trainedOn },
  };
}

// --- CSV parsing -----------------------------------------------------------------------------

/** The delimiter of the first line: comma, semicolon or tab, whichever appears most outside quotes. */
export function detectDelimiter(text: string): "," | ";" | "\t" {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "\n" || char === "\r")) break;
    else if (!quoted && char in counts) counts[char as keyof typeof counts] += 1;
  }
  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","]) return "\t";
  return ",";
}

/**
 * Parses CSV text into rows of cells: double-quoted cells (with "" for a quote, and line breaks
 * inside), CRLF or LF line ends, a leading byte order mark, and comma, semicolon or tab
 * delimiters (detected from the first line). Cells are trimmed; blank lines are dropped. Each row
 * keeps its 1-based line number.
 */
export function parseCsv(input: string): { line: number; cells: string[] }[] {
  const text = input.replace(/^﻿/, "");
  const delimiter = detectDelimiter(text);
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  const endRow = () => {
    cells.push(cell);
    const trimmed = cells.map((value) => value.trim());
    if (trimmed.some(Boolean)) rows.push({ line: rowLine, cells: trimmed });
    cells = [];
    cell = "";
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else {
        if (char === "\n") line += 1;
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      endRow();
      line += 1;
      rowLine = line;
    } else {
      cell += char;
    }
  }
  endRow();
  return rows;
}

// --- Attendance lists ------------------------------------------------------------------------

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MEMBER_NUMBER_PATTERN = /^(PN[-\s]?)?\d{3,12}$/i;

export function looksLikeEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function looksLikeMemberNumber(value: string): boolean {
  return MEMBER_NUMBER_PATTERN.test(value.trim());
}

/**
 * A member number as compared: upper case without spaces, and for Toastmasters' numbers ("PN-"
 * and digits, or digits only) just the digits without leading zeros, so "PN-01234567",
 * "pn 1234567" and "01234567" all match.
 */
export function memberNumberKey(value: string | null | undefined): string | null {
  const compact = value?.replace(/\s+/g, "").toUpperCase() ?? "";
  if (!compact) return null;
  const digits = compact.replace(/^PN-?/, "");
  if (/^\d+$/.test(digits)) return `#${digits.replace(/^0+/, "") || "0"}`;
  return compact;
}

export function emailKey(value: string | null | undefined): string | null {
  const email = value?.trim().toLowerCase();
  return email || null;
}

export type AttendanceEntry = {
  line: number;
  memberNumber: string | null;
  email: string | null;
  name: string | null;
};

export type ParsedAttendance = {
  entries: AttendanceEntry[];
  /** Rows with neither a member number nor an email. */
  invalid: { line: number; text: string }[];
  /** Rows repeating an earlier row's member number or email; ignored. */
  duplicates: number;
  /** True when the first row was taken as column headings. */
  hasHeader: boolean;
};

type Columns = { member: number; email: number; name: number };

/** Column positions from a header row, or null when the row isn't one. */
export function headerColumns(cells: string[]): Columns | null {
  if (cells.some((cell) => looksLikeEmail(cell) || looksLikeMemberNumber(cell))) return null;
  const find = (test: (heading: string) => boolean) =>
    cells.findIndex((cell) => test(cell.toLowerCase()));
  const email = find((heading) => /e-?mail/.test(heading));
  const member = find(
    (heading) =>
      !/club|district|area|division|phone|mobile/.test(heading) &&
      /member|customer|\bpn\b|\bid\b|number|\bno\.?\b/.test(heading),
  );
  const name = find(
    (heading) => !/club|district|area|division|e-?mail/.test(heading) && /name/.test(heading),
  );
  if (email < 0 && member < 0 && name < 0) return null;
  return { member, email, name };
}

/**
 * The people on an attendance list. With a header row, the member number, email and name come
 * from the columns named for them; without one, any cell that looks like an email or a member
 * number is used, and the first other text cell is taken as the name.
 */
export function parseAttendance(text: string): ParsedAttendance | Fail {
  const rows = parseCsv(text);
  if (rows.length === 0) return { ok: false, error: "The list is empty." };

  const columns = headerColumns(rows[0].cells);
  if (columns && columns.member < 0 && columns.email < 0) {
    return {
      ok: false,
      error:
        "The first row looks like column headings, but none is a member number or an email. Name a column “Member number” or “Email”.",
    };
  }
  const body = columns ? rows.slice(1) : rows;
  if (body.length > ATTENDANCE_MAX_ROWS) {
    return {
      ok: false,
      error: `The list has ${body.length} rows; at most ${ATTENDANCE_MAX_ROWS} can be checked at once.`,
    };
  }

  const entries: AttendanceEntry[] = [];
  const invalid: ParsedAttendance["invalid"] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  for (const row of body) {
    let memberNumber: string | null = null;
    let email: string | null = null;
    let name: string | null = null;
    if (columns) {
      const at = (index: number) => (index >= 0 ? row.cells[index]?.trim() || null : null);
      memberNumber = at(columns.member);
      email = at(columns.email);
      name = at(columns.name);
      if (email && !looksLikeEmail(email)) email = null;
    } else {
      for (const cell of row.cells) {
        if (!cell) continue;
        if (!email && looksLikeEmail(cell)) email = cell;
        else if (!memberNumber && looksLikeMemberNumber(cell)) memberNumber = cell;
        else if (!name && /[A-Za-z]/.test(cell) && !looksLikeEmail(cell)) name = cell;
      }
    }

    if (!memberNumber && !email) {
      invalid.push({ line: row.line, text: row.cells.filter(Boolean).join(", ").slice(0, 200) });
      continue;
    }
    const keys = [memberNumberKey(memberNumber), emailKey(email)].filter(
      (key): key is string => key !== null,
    );
    if (keys.some((key) => seen.has(key))) {
      duplicates += 1;
      continue;
    }
    for (const key of keys) seen.add(key);
    entries.push({ line: row.line, memberNumber, email, name });
  }

  return { entries, invalid, duplicates, hasHeader: columns !== null };
}

export type AttendanceUser = {
  id: string;
  name: string;
  email: string;
  memberNumber: string;
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string | null;
};

export type AttendanceMatch = {
  line: number;
  user: AttendanceUser;
  /** The club officer role credited (from the profile). */
  role: string;
};

export type AttendancePreview = {
  /** Will be credited on confirm. */
  toCredit: AttendanceMatch[];
  /** Already credited for this round; left as they are. */
  alreadyCredited: { line: number; user: AttendanceUser }[];
  /** Registered, but the profile has no club or no club officer role, so there's nothing to credit. */
  notCreditable: { line: number; user: AttendanceUser; problem: string }[];
  /** Nobody registered on TLI has this member number or email. */
  unmatched: AttendanceEntry[];
  invalid: ParsedAttendance["invalid"];
  duplicates: number;
};

/**
 * Matches an attendance list to registered users: by member number first, then by email. Each
 * person is listed once (a second row for the same person counts as a duplicate).
 */
export function matchAttendance(
  parsed: Pick<ParsedAttendance, "entries" | "invalid" | "duplicates">,
  users: AttendanceUser[],
  creditedUserIds: Set<string>,
): AttendancePreview {
  const byMember = new Map<string, AttendanceUser>();
  const byEmail = new Map<string, AttendanceUser>();
  for (const user of users) {
    const member = memberNumberKey(user.memberNumber);
    if (member && !byMember.has(member)) byMember.set(member, user);
    const email = emailKey(user.email);
    if (email) byEmail.set(email, user);
  }

  const preview: AttendancePreview = {
    toCredit: [],
    alreadyCredited: [],
    notCreditable: [],
    unmatched: [],
    invalid: parsed.invalid,
    duplicates: parsed.duplicates,
  };
  const listed = new Set<string>();

  for (const entry of parsed.entries) {
    const member = memberNumberKey(entry.memberNumber);
    const email = emailKey(entry.email);
    const user = (member && byMember.get(member)) || (email && byEmail.get(email)) || null;
    if (!user) {
      preview.unmatched.push(entry);
      continue;
    }
    if (listed.has(user.id)) {
      preview.duplicates += 1;
      continue;
    }
    listed.add(user.id);

    const role = clubOfficerRole(user.officerRole);
    if (creditedUserIds.has(user.id)) preview.alreadyCredited.push({ line: entry.line, user });
    else if (!canonicalClubNumber(user.clubNumber)) {
      preview.notCreditable.push({ line: entry.line, user, problem: "No club on their profile" });
    } else if (!role) {
      preview.notCreditable.push({
        line: entry.line,
        user,
        problem: user.officerRole?.trim()
          ? `${user.officerRole.trim()} isn't a club officer role`
          : "No officer role on their profile",
      });
    } else preview.toCredit.push({ line: entry.line, user, role });
  }
  return preview;
}

// --- Audit summaries -------------------------------------------------------------------------

type Person = { name: string | null; email: string };

function personText(person: Person): string {
  const name = person.name?.trim();
  return name ? `${name} <${person.email}>` : person.email;
}

/** "Credited Ann <ann@…> as Club President of club 1234 for "Round 1" (trained in person): …" */
export function creditSummary(input: {
  user: Person;
  roundName: string;
  clubNumber: string;
  clubName?: string | null;
  officerRole: string;
  reason: string;
  granted: boolean;
}): string {
  const club = input.clubName?.trim()
    ? `${input.clubName.trim()} (#${input.clubNumber})`
    : `club #${input.clubNumber}`;
  return input.granted
    ? `Credited ${personText(input.user)} with officer training in person for "${input.roundName}" as ${input.officerRole} of ${club}. Reason: ${input.reason}`
    : `Removed ${personText(input.user)}'s in-person training credit for "${input.roundName}" (${input.officerRole} of ${club}; reason was: ${input.reason}).`;
}

/** The one audit entry for an imported attendance list: counts, not names. */
export function attendanceSummary(input: {
  roundName: string;
  reason: string;
  credited: number;
  alreadyCredited: number;
  notCreditable: number;
  unmatched: number;
}): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const extra = [
    input.alreadyCredited ? `${input.alreadyCredited} already credited` : "",
    input.notCreditable ? `${input.notCreditable} without a club officer role` : "",
    input.unmatched ? `${input.unmatched} not registered on TLI` : "",
  ].filter(Boolean);
  return `Credited ${plural(input.credited, "officer")} with officer training in person for "${input.roundName}" from an attendance list. Reason: ${input.reason}${extra.length ? `. Not credited: ${extra.join(", ")}.` : ""}`;
}

// --- Report rows -----------------------------------------------------------------------------

export const IN_PERSON_COURSE_LABEL = "Trained in person";

/** A stored credit as the Clubs report reads it: like a completion, marked as a credit. */
export type StoredCredit = {
  userId: string;
  name: string;
  memberNumber: string;
  clubNumber: string;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string;
  reason: string;
  trainedOn: Date | null;
  createdAt: Date;
};

export function creditAsCompletion(credit: StoredCredit): ReportCompletion {
  return {
    userId: credit.userId,
    name: credit.name,
    memberNumber: credit.memberNumber,
    clubNumber: credit.clubNumber,
    clubName: credit.clubName,
    district: credit.district,
    division: credit.division,
    area: credit.area,
    officerRole: credit.officerRole,
    courseTitle: IN_PERSON_COURSE_LABEL,
    completedAt: credit.trainedOn ?? credit.createdAt,
    credit: { reason: credit.reason },
  };
}

// --- Database --------------------------------------------------------------------------------

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

const STORED_CREDIT_SELECT = {
  userId: true,
  name: true,
  memberNumber: true,
  clubNumber: true,
  clubName: true,
  district: true,
  division: true,
  area: true,
  officerRole: true,
  reason: true,
  trainedOn: true,
  createdAt: true,
} as const;

/** A round's training credits, as report completions (see creditAsCompletion). */
export async function loadRoundCredits(round: Pick<RoundDates, "id">): Promise<ReportCompletion[]> {
  const prisma = await db();
  const credits = await prisma.trainingCredit.findMany({
    where: { roundId: round.id },
    select: STORED_CREDIT_SELECT,
  });
  return credits.map(creditAsCompletion);
}

/** One person's credits, newest round first, for their admin page. */
export async function listUserCredits(userId: string) {
  const prisma = await db();
  return prisma.trainingCredit.findMany({
    where: { userId },
    orderBy: [{ round: { startsOn: "desc" } }, { createdAt: "desc" }],
    select: {
      id: true,
      reason: true,
      source: true,
      trainedOn: true,
      clubNumber: true,
      clubName: true,
      officerRole: true,
      createdByName: true,
      createdAt: true,
      round: { select: { id: true, name: true } },
    },
  });
}

const ATTENDANCE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  memberNumber: true,
  clubNumber: true,
  clubName: true,
  district: true,
  division: true,
  area: true,
  officerRole: true,
} as const;

type Client = Pick<Awaited<ReturnType<typeof db>>, "user" | "trainingCredit">;

/**
 * Previews an attendance list for a round. Every registered user is read to match on, so member
 * numbers match however they're written (memberNumberKey); a district has a few thousand at most.
 */
export async function previewAttendance(
  parsed: ParsedAttendance,
  roundId: string,
  client?: Client,
): Promise<AttendancePreview> {
  const prisma = client ?? (await db());
  const [users, credited] = await Promise.all([
    prisma.user.findMany({ select: ATTENDANCE_USER_SELECT }),
    prisma.trainingCredit.findMany({ where: { roundId }, select: { userId: true } }),
  ]);
  return matchAttendance(parsed, users, new Set(credited.map((credit) => credit.userId)));
}
