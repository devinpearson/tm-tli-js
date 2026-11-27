/**
 * "Remind outstanding officers": one email to each of a club's registered officers who aren't
 * trained this round, plus a WhatsApp message the sender can paste into the club's group.
 *
 * Any caller that has decided the sender may remind this club can use sendClubReminder (the
 * admin Clubs report, and Area or Division Directors for their own clubs); it doesn't check who
 * the sender is. It is limited to one reminder per club per round every
 * CLUB_REMINDER_INTERVAL_DAYS, recorded as a ClubReminder plus an audit entry. People who turned
 * reminder emails off (User.emailReminders) are skipped, and every email carries the same
 * one-click unsubscribe link as course reminders.
 *
 * The builders are pure and unit-tested; prisma is imported where it's used.
 */

import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import {
  type ClubStatusRow,
  loadClubStatus,
  type OutstandingOfficer,
  outstandingPeople,
} from "@/lib/club-status";
import { canonicalClubNumber } from "@/lib/clubs";
import { EMAIL_BRAND, renderEmail } from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import {
  CLUB_OFFICER_ROLES,
  formatRoundDate,
  getTimeZone,
  OFFICERS_TRAINED_GOAL,
  type RoundDates,
  roundStatus,
} from "@/lib/training-rounds";
import { createUnsubscribeToken, listUnsubscribeHeaders, unsubscribeUrl } from "@/lib/unsubscribe";

/** At most one reminder per club per round in this many days. */
export const CLUB_REMINDER_INTERVAL_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export type LastClubReminder = { createdAt: Date; sentByName: string; recipients: number };

/** When the club may next be reminded, or null when it may be now. */
export function nextReminderAt(
  last: { createdAt: Date } | null,
  now: Date = new Date(),
): Date | null {
  if (!last) return null;
  const next = new Date(last.createdAt.getTime() + CLUB_REMINDER_INTERVAL_DAYS * DAY_MS);
  return next > now ? next : null;
}

/** "today", "yesterday", "3 days ago": how long ago, in whole calendar days in `timeZone`. */
export function daysAgoLabel(when: Date, now: Date = new Date(), timeZone = "UTC"): string {
  const day = (date: Date) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
    return Date.parse(`${parts}T00:00:00Z`);
  };
  const days = Math.round((day(now) - day(when)) / DAY_MS);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** "Last reminded 2 days ago (24 Nov 2026, 14:05) by Ann Admin". */
export function lastRemindedLabel(
  last: Pick<LastClubReminder, "createdAt" | "sentByName">,
  now: Date = new Date(),
  timeZone = "UTC",
): string {
  const at = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(last.createdAt);
  return `Last reminded ${daysAgoLabel(last.createdAt, now, timeZone)} (${at}) by ${last.sentByName}`;
}

/** A first name only, for messages shared outside TLI. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

function clubLabel(club: Pick<ClubStatusRow, "clubName" | "clubNumber">): string {
  return club.clubName?.trim() || `Club ${club.clubNumber}`;
}

/**
 * The WhatsApp message for a club's group: the club, the round, how many more officers are
 * needed, and who is still outstanding by role, by first name only (the group may include
 * members who aren't officers). Roles nobody holds on TLI are listed as "not signed up yet".
 */
export function clubWhatsAppMessage(input: {
  club: Pick<ClubStatusRow, "clubName" | "clubNumber" | "roles" | "trainedCount" | "needed">;
  roundName: string;
  roundEndsOn: Date;
  url: string;
}): string {
  const { club } = input;
  const lines = [
    `Hi ${clubLabel(club)} officers! Officer training for ${input.roundName} closes on ${formatRoundDate(input.roundEndsOn)}.`,
    club.needed > 0
      ? `We have ${club.trainedCount} of ${CLUB_OFFICER_ROLES.length} officers trained and need ${club.needed} more for Distinguished Club Program goal 9 (${OFFICERS_TRAINED_GOAL} officers trained).`
      : `We have ${club.trainedCount} of ${CLUB_OFFICER_ROLES.length} officers trained, so we've reached ${OFFICERS_TRAINED_GOAL}. Let's get everyone done.`,
  ];
  const waiting = club.roles
    .filter((role) => role.status !== "trained")
    .map((role) => {
      const names = role.outstanding.map((person) => firstName(person.name)).filter(Boolean);
      return `- ${role.role}: ${names.length ? names.join(", ") : "not signed up yet"}`;
    });
  if (waiting.length) lines.push("", "Still to do:", ...waiting);
  lines.push("", `The training is online: ${input.url}`);
  return lines.join("\n");
}

/**
 * What a club's reminder buttons show: whether "Remind outstanding officers" is on (and why
 * not), when it was last used, and the WhatsApp message. Used by the admin Clubs report and the
 * leader view alike.
 */
export function clubReminderActions(input: {
  club: Pick<ClubStatusRow, "clubName" | "clubNumber" | "roles" | "trainedCount" | "needed">;
  round: RoundDates;
  last: LastClubReminder | null;
  now: Date;
  timeZone: string;
  origin: string;
  endpoint?: string;
}) {
  const { club, round, last, now, timeZone } = input;
  const isOpen = roundStatus(round, now, timeZone) === "current";
  const nextAt = nextReminderAt(last, now);
  const outstanding = outstandingPeople(club).length;
  let disabledReason: string | null = null;
  if (!isOpen) disabledReason = "Reminders can be sent while the round is open.";
  else if (nextAt) {
    disabledReason = `Clubs can be reminded once every ${CLUB_REMINDER_INTERVAL_DAYS} days.`;
  } else if (outstanding === 0) {
    disabledReason = "Nobody registered at this club is waiting to finish.";
  }
  return {
    roundId: round.id,
    canRemind: disabledReason === null,
    disabledReason,
    lastReminded: last ? lastRemindedLabel(last, now, timeZone) : null,
    whatsAppMessage: clubWhatsAppMessage({
      club,
      roundName: round.name,
      roundEndsOn: round.endsOn,
      url: input.origin,
    }),
    ...(input.endpoint ? { endpoint: input.endpoint } : {}),
  };
}

/** The reminder email to one outstanding officer. */
export function buildClubReminderEmail(input: {
  /** `roles`, when given, are every role they're outstanding for (one email per person). */
  officer: Pick<OutstandingOfficer, "name" | "role" | "status"> & { roles?: readonly string[] };
  club: Pick<ClubStatusRow, "clubName" | "clubNumber" | "trainedCount" | "needed">;
  roundName: string;
  roundEndsOn: Date;
  senderName: string;
  origin: string;
  unsubscribeUrl: string;
}) {
  const origin = input.origin.replace(/\/+$/, "");
  const club = clubLabel(input.club);
  const ends = formatRoundDate(input.roundEndsOn);
  const subject =
    input.club.needed > 0
      ? `${club} needs ${input.club.needed} more officer${input.club.needed === 1 ? "" : "s"} trained by ${ends}`
      : `Finish your officer training by ${ends}`;
  const progress =
    input.club.needed > 0
      ? `${club} has ${input.club.trainedCount} of ${CLUB_OFFICER_ROLES.length} officers trained for ${input.roundName} and needs ${input.club.needed} more for Distinguished Club Program goal 9 (${OFFICERS_TRAINED_GOAL} officers trained).`
      : `${club} has ${input.club.trainedCount} of ${CLUB_OFFICER_ROLES.length} officers trained for ${input.roundName}. Your training still counts for you and the club.`;
  const roles = input.officer.roles?.length ? input.officer.roles : [input.officer.role];
  const asRoles = roles.join(" and ");
  const yours =
    input.officer.status === "in_progress"
      ? `You've started officer training as ${asRoles}. Carry on from where you stopped; it needs finishing by ${ends}.`
      : `You're listed as ${asRoles} and haven't started officer training this round yet. It needs finishing by ${ends}.`;

  const rendered = renderEmail({
    heading: "Officer training reminder",
    paragraphs: [`Hi ${firstName(input.officer.name)},`, progress, yours],
    button: { label: "Go to your training", href: `${origin}/dashboard` },
    footer: [
      `${input.senderName} sent this reminder through ${EMAIL_BRAND} because you're registered as an officer of ${club} and haven't finished officer training for ${input.roundName}.`,
    ],
    footerLinks: [
      { label: "Unsubscribe from reminders", href: input.unsubscribeUrl },
      { label: "Email settings on your profile", href: `${origin}/profile` },
    ],
  });
  return { subject, ...rendered };
}

// --- Database --------------------------------------------------------------------------------

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** The latest reminder per club in a round. */
export async function loadLastClubReminders(
  roundId: string,
  clubNumbers?: string[],
): Promise<Map<string, LastClubReminder>> {
  const prisma = await db();
  const reminders = await prisma.clubReminder.findMany({
    where: { roundId, ...(clubNumbers ? { clubNumber: { in: clubNumbers } } : {}) },
    orderBy: { createdAt: "desc" },
    select: { clubNumber: true, createdAt: true, sentByName: true, recipients: true },
  });
  const latest = new Map<string, LastClubReminder>();
  for (const { clubNumber, ...reminder } of reminders) {
    if (!latest.has(clubNumber)) latest.set(clubNumber, reminder);
  }
  return latest;
}

type SendFn = (message: {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}) => Promise<unknown>;

export type ClubReminderResult =
  | {
      ok: true;
      sent: number;
      failed: number;
      /** Outstanding officers skipped because reminder emails are off for them. */
      optedOut: number;
      reminder: LastClubReminder;
    }
  | { ok: false; reason: "invalid_club" | "sender_missing"; error: string }
  | { ok: false; reason: "round_not_open"; error: string }
  | { ok: false; reason: "no_recipients"; error: string; optedOut: number }
  | {
      ok: false;
      reason: "rate_limited";
      error: string;
      last: LastClubReminder;
      nextAt: Date;
    }
  | { ok: false; reason: "send_failed"; error: string };

/** The HTTP status for each refusal, for the routes that send reminders. */
export const CLUB_REMINDER_STATUS: Record<
  Exclude<ClubReminderResult, { ok: true }>["reason"],
  number
> = {
  invalid_club: 400,
  sender_missing: 403,
  round_not_open: 409,
  no_recipients: 409,
  rate_limited: 429,
  send_failed: 502,
};

/**
 * Emails a club's outstanding officers about `round`. The caller has already decided `sender`
 * may remind this club. Only for the round that's open now. The rate-limit check and the
 * ClubReminder row are written under a per-club lock so two clicks can't both send; if no email
 * could be sent the row is removed again so it can be retried.
 */
export async function sendClubReminder(options: {
  clubNumber: string;
  round: RoundDates;
  sender: { id: string };
  origin: string;
  now?: Date;
  send?: SendFn;
}): Promise<ClubReminderResult> {
  const now = options.now ?? new Date();
  const { round } = options;
  const clubNumber = canonicalClubNumber(options.clubNumber);
  if (!clubNumber) return { ok: false, reason: "invalid_club", error: "That isn't a club number." };
  if (roundStatus(round, now, getTimeZone()) !== "current") {
    return {
      ok: false,
      reason: "round_not_open",
      error: "Reminders can only be sent during the round that's open now.",
    };
  }

  const prisma = await db();
  const send = options.send ?? (await import("@/lib/email")).sendEmail;
  const sender = await findActor(prisma, options.sender.id);
  if (!sender) return { ok: false, reason: "sender_missing", error: "Your account wasn't found." };
  const senderName = sender.name?.trim() || sender.email;

  const { rows } = await loadClubStatus({ round, clubNumbers: [clubNumber], includeListed: false });
  const club = rows[0];
  // Each person once, even when they're outstanding for two roles.
  const outstanding = club ? outstandingPeople(club) : [];
  const people = outstanding.length
    ? await prisma.user.findMany({
        where: { id: { in: outstanding.map((person) => person.userId) } },
        select: { id: true, email: true, emailReminders: true },
      })
    : [];
  const byId = new Map(people.map((person) => [person.id, person]));
  const recipients = outstanding.flatMap((officer) => {
    const person = byId.get(officer.userId);
    return person?.emailReminders ? [{ officer, email: person.email }] : [];
  });
  const optedOut = outstanding.length - recipients.length;
  if (!club || recipients.length === 0) {
    return {
      ok: false,
      reason: "no_recipients",
      optedOut,
      error: optedOut
        ? "Everyone outstanding has turned reminder emails off. Try the WhatsApp message instead."
        : "Nobody registered at this club is waiting to finish officer training.",
    };
  }

  const claim = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`club-reminder:${clubNumber}`}))`;
    const last = await tx.clubReminder.findFirst({
      where: { clubNumber, roundId: round.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, sentByName: true, recipients: true },
    });
    const nextAt = nextReminderAt(last, now);
    if (last && nextAt) return { claimed: false as const, last, nextAt };
    const reminder = await tx.clubReminder.create({
      data: {
        clubNumber,
        roundId: round.id,
        sentById: sender.id,
        sentByName: senderName,
        recipients: recipients.length,
        createdAt: now,
      },
    });
    return { claimed: true as const, reminder };
  });
  if (!claim.claimed) {
    return {
      ok: false,
      reason: "rate_limited",
      last: claim.last,
      nextAt: claim.nextAt,
      error: `This club was reminded ${daysAgoLabel(claim.last.createdAt, now, getTimeZone())} by ${claim.last.sentByName}. Clubs can be reminded once every ${CLUB_REMINDER_INTERVAL_DAYS} days.`,
    };
  }

  let sent = 0;
  let failed = 0;
  for (const { officer, email } of recipients) {
    try {
      const link = unsubscribeUrl(options.origin, createUnsubscribeToken(officer.userId));
      const message = buildClubReminderEmail({
        officer,
        club,
        roundName: round.name,
        roundEndsOn: round.endsOn,
        senderName,
        origin: options.origin,
        unsubscribeUrl: link,
      });
      await send({ to: email, ...message, headers: listUnsubscribeHeaders(link) });
      sent += 1;
    } catch (error) {
      failed += 1;
      logger.error("Club reminder email failed", { userId: officer.userId, clubNumber, error });
    }
  }

  if (sent === 0) {
    await prisma.clubReminder.delete({ where: { id: claim.reminder.id } });
    return {
      ok: false,
      reason: "send_failed",
      error: "The reminder emails couldn't be sent. Try again.",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.clubReminder.update({ where: { id: claim.reminder.id }, data: { recipients: sent } });
    await recordAudit(tx, {
      actor: sender,
      action: AUDIT_ACTIONS.clubReminder,
      summary: clubReminderSummary({ club, roundName: round.name, sent, failed, optedOut }),
    });
  });

  return {
    ok: true,
    sent,
    failed,
    optedOut,
    reminder: { createdAt: claim.reminder.createdAt, sentByName: senderName, recipients: sent },
  };
}

/** The audit entry's text: the club, the round and counts, not who was emailed. */
export function clubReminderSummary(input: {
  club: Pick<ClubStatusRow, "clubName" | "clubNumber">;
  roundName: string;
  sent: number;
  failed: number;
  optedOut: number;
}): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const extra = [
    input.failed ? `${input.failed} failed` : "",
    input.optedOut ? `${input.optedOut} skipped (reminders off)` : "",
  ].filter(Boolean);
  return `Reminded ${plural(input.sent, "officer")} of ${clubLabel(input.club)} (#${input.club.clubNumber}) about officer training for "${input.roundName}".${extra.length ? ` ${extra.join(", ")}.` : ""}`;
}
