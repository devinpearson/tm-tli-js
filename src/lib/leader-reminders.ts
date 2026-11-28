/**
 * "Remind leaders who haven't finished" on /admin/leaders (backlog 7.7): one email to each
 * district leader on TLI who hasn't finished the courses for their leader roles, listing what's
 * left. Leaders with reminder emails off (User.emailReminders) are skipped, and so is anyone
 * reminded in the last LEADER_REMINDER_INTERVAL_DAYS, so a second click doesn't email everyone
 * twice. Leaders who aren't on TLI can't be emailed; the roster lists them to invite instead.
 *
 * The rules and the email are pure and unit-tested; sendLeaderReminders reads and writes the
 * database.
 */

import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { firstName } from "@/lib/club-reminders";
import { EMAIL_BRAND, renderEmail } from "@/lib/email-templates";
import { type LeaderTrackRow, outstandingCourses } from "@/lib/leader-track";
import { logger } from "@/lib/logger";
import { createUnsubscribeToken, listUnsubscribeHeaders, unsubscribeUrl } from "@/lib/unsubscribe";

/** A leader isn't reminded again within this many days. */
export const LEADER_REMINDER_INTERVAL_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Not trained yet, with a course they can do (not "no course for this role yet"). */
export function needsLeaderReminder(row: Pick<LeaderTrackRow, "status">): boolean {
  return row.status === "not_started" || row.status === "in_progress";
}

export type LeaderReminderPlan = {
  /** Who'd be emailed now. */
  recipients: LeaderTrackRow[];
  /** Not trained but reminded in the last few days. */
  recentlyReminded: LeaderTrackRow[];
  /** Not trained but reminder emails are off. */
  optedOut: LeaderTrackRow[];
};

/**
 * Who a reminder would go to: leaders not yet trained, less anyone reminded since
 * `now - LEADER_REMINDER_INTERVAL_DAYS` (`lastReminded`) or with reminders off (`optedOut`).
 */
export function planLeaderReminders(input: {
  rows: LeaderTrackRow[];
  lastReminded: ReadonlyMap<string, Date>;
  optedOut: ReadonlySet<string>;
  now?: Date;
}): LeaderReminderPlan {
  const now = input.now ?? new Date();
  const since = now.getTime() - LEADER_REMINDER_INTERVAL_DAYS * DAY_MS;
  const plan: LeaderReminderPlan = { recipients: [], recentlyReminded: [], optedOut: [] };
  for (const row of input.rows) {
    if (!needsLeaderReminder(row)) continue;
    const last = input.lastReminded.get(row.userId);
    if (last && last.getTime() > since) plan.recentlyReminded.push(row);
    else if (input.optedOut.has(row.userId)) plan.optedOut.push(row);
    else plan.recipients.push(row);
  }
  return plan;
}

/** The reminder to one leader: their roles and the courses still to finish. */
export function buildLeaderReminderEmail(input: {
  row: Pick<LeaderTrackRow, "name" | "roles" | "status">;
  senderName: string;
  origin: string;
  unsubscribeUrl: string;
  target: number;
}) {
  const origin = input.origin.replace(/\/+$/, "");
  const roles = input.row.roles
    .filter((role) => role.status !== "no_courses")
    .map((role) => role.role);
  const asRoles = roles.join(" and ");
  const left = outstandingCourses(input.row);
  const subject =
    left.length === 1
      ? `One course left in your ${asRoles} training`
      : `${left.length} courses left in your ${asRoles} training`;
  const status =
    input.row.status === "in_progress"
      ? `You've started the training for ${asRoles}. Here's what's left:`
      : `The training for ${asRoles} is waiting for you. These are the courses for your role:`;

  const rendered = renderEmail({
    heading: "Your district leader training",
    paragraphs: [
      `Hi ${firstName(input.row.name)},`,
      `The district aims to have ${input.target}% of its Area Directors, Division Directors and district leaders trained.`,
      status,
      { items: left.map((title) => ({ text: title })) },
    ],
    button: { label: "Go to your training", href: `${origin}/dashboard` },
    footer: [
      `${input.senderName} sent this reminder through ${EMAIL_BRAND} because you're registered as ${asRoles} and haven't finished the training for it.`,
    ],
    footerLinks: [
      { label: "Unsubscribe from reminders", href: input.unsubscribeUrl },
      { label: "Email settings on your profile", href: `${origin}/profile` },
    ],
  });
  return { subject, ...rendered };
}

/** The audit entry: counts only, not who was emailed. */
export function leaderReminderSummary(input: {
  sent: number;
  failed: number;
  recentlyReminded: number;
  optedOut: number;
}): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const extra = [
    input.failed ? `${input.failed} failed` : "",
    input.recentlyReminded ? `${input.recentlyReminded} skipped (reminded recently)` : "",
    input.optedOut ? `${input.optedOut} skipped (reminders off)` : "",
  ].filter(Boolean);
  return `Reminded ${plural(input.sent, "district leader")} to finish their leader training.${extra.length ? ` ${extra.join(", ")}.` : ""}`;
}

// --- Database --------------------------------------------------------------------------------

type SendFn = (message: {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}) => Promise<unknown>;

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** The latest reminder per leader, and who has reminders off. */
export async function loadLeaderReminderState(userIds: string[]) {
  const prisma = await db();
  if (userIds.length === 0) {
    return { lastReminded: new Map<string, Date>(), optedOut: new Set<string>() };
  }
  const [reminders, optedOut] = await Promise.all([
    prisma.leaderReminder.findMany({
      where: { userId: { in: userIds } },
      orderBy: { createdAt: "desc" },
      select: { userId: true, createdAt: true },
    }),
    prisma.user.findMany({
      where: { id: { in: userIds }, emailReminders: false },
      select: { id: true },
    }),
  ]);
  const lastReminded = new Map<string, Date>();
  for (const reminder of reminders) {
    if (!lastReminded.has(reminder.userId)) lastReminded.set(reminder.userId, reminder.createdAt);
  }
  return { lastReminded, optedOut: new Set(optedOut.map((user) => user.id)) };
}

export type LeaderReminderResult =
  | { ok: false; reason: "sender_missing" | "no_recipients" | "send_failed"; error: string }
  | { ok: true; sent: number; failed: number; recentlyReminded: number; optedOut: number };

/**
 * Emails every leader who needs a reminder now. The plan is worked out and the LeaderReminder
 * rows written under one lock, so two clicks can't both send; a row whose email fails is removed
 * again so that leader can be retried.
 */
export async function sendLeaderReminders(options: {
  sender: { id: string };
  origin: string;
  now?: Date;
  send?: SendFn;
}): Promise<LeaderReminderResult> {
  const now = options.now ?? new Date();
  const prisma = await db();
  const sender = await findActor(prisma, options.sender.id);
  if (!sender) return { ok: false, reason: "sender_missing", error: "Your account wasn't found." };
  const senderName = sender.name?.trim() || sender.email;
  const { loadLeaderTrack } = await import("@/lib/leader-track");
  const { rows, summary } = await loadLeaderTrack();
  const send = options.send ?? (await import("@/lib/email")).sendEmail;

  const claim = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('leader-reminders'))`;
    const userIds = rows.filter(needsLeaderReminder).map((row) => row.userId);
    const reminders = await tx.leaderReminder.findMany({
      where: { userId: { in: userIds } },
      orderBy: { createdAt: "desc" },
      select: { userId: true, createdAt: true },
    });
    const lastReminded = new Map<string, Date>();
    for (const reminder of reminders) {
      if (!lastReminded.has(reminder.userId)) lastReminded.set(reminder.userId, reminder.createdAt);
    }
    const people = await tx.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, email: true, emailReminders: true },
    });
    const optedOut = new Set(people.filter((p) => !p.emailReminders).map((p) => p.id));
    const plan = planLeaderReminders({ rows, lastReminded, optedOut, now });
    const created = new Map<string, string>();
    for (const row of plan.recipients) {
      const reminder = await tx.leaderReminder.create({
        data: { userId: row.userId, sentById: sender.id, sentByName: senderName, createdAt: now },
        select: { id: true },
      });
      created.set(row.userId, reminder.id);
    }
    const emails = new Map(people.map((p) => [p.id, p.email]));
    return { plan, created, emails };
  });

  const { plan, created, emails } = claim;
  if (plan.recipients.length === 0) {
    return {
      ok: false,
      reason: "no_recipients",
      error:
        plan.recentlyReminded.length > 0
          ? `Everyone who hasn't finished was reminded in the last ${LEADER_REMINDER_INTERVAL_DAYS} days.`
          : "Every leader on TLI has finished, or has reminders turned off.",
    };
  }

  let sent = 0;
  const failedIds: string[] = [];
  for (const row of plan.recipients) {
    const email = emails.get(row.userId);
    try {
      if (!email) throw new Error("No email address");
      const link = unsubscribeUrl(options.origin, createUnsubscribeToken(row.userId));
      const message = buildLeaderReminderEmail({
        row,
        senderName,
        origin: options.origin,
        unsubscribeUrl: link,
        target: summary.target,
      });
      await send({ to: email, ...message, headers: listUnsubscribeHeaders(link) });
      sent += 1;
    } catch (error) {
      failedIds.push(row.userId);
      logger.error("Leader reminder email failed", { userId: row.userId, error });
    }
  }

  await prisma.$transaction(async (tx) => {
    const ids = failedIds.flatMap((userId) => created.get(userId) ?? []);
    if (ids.length) await tx.leaderReminder.deleteMany({ where: { id: { in: ids } } });
    if (sent > 0) {
      await recordAudit(tx, {
        actor: sender,
        action: AUDIT_ACTIONS.leaderReminder,
        summary: leaderReminderSummary({
          sent,
          failed: failedIds.length,
          recentlyReminded: plan.recentlyReminded.length,
          optedOut: plan.optedOut.length,
        }),
      });
    }
  });

  if (sent === 0) {
    return {
      ok: false,
      reason: "send_failed",
      error: "The reminder emails couldn't be sent. Try again.",
    };
  }
  return {
    ok: true,
    sent,
    failed: failedIds.length,
    recentlyReminded: plan.recentlyReminded.length,
    optedOut: plan.optedOut.length,
  };
}
