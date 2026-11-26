import { createHash, timingSafeEqual } from "node:crypto";
import { CourseProgressStatus, Prisma } from "@prisma/client";

import { EMAIL_BRAND, renderEmail } from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import { createUnsubscribeToken, listUnsubscribeHeaders, unsubscribeUrl } from "@/lib/unsubscribe";

/**
 * Reminder emails to learners who started a course and haven't finished it.
 *
 * A course is due a reminder when it is IN_PROGRESS, not completed, on a published course, the
 * learner has reminders on, nothing has happened on it for INACTIVE_DAYS (CourseProgress.updatedAt)
 * and it hasn't been reminded about in the last REMIND_EVERY_DAYS. Each run sends at most one
 * email per learner, listing all their due courses, to at most BATCH_SIZE learners; the rest wait
 * for the next run. Run it daily: POST /api/cron/reminders (deploy/README.md).
 */

export const INACTIVE_DAYS = 7;
export const REMIND_EVERY_DAYS = 14;
export const BATCH_SIZE = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

export function reminderCutoffs(now: Date) {
  return {
    /** Last activity must be before this. */
    inactiveBefore: new Date(now.getTime() - INACTIVE_DAYS * DAY_MS),
    /** The previous reminder, if any, must be before this. */
    remindedBefore: new Date(now.getTime() - REMIND_EVERY_DAYS * DAY_MS),
  };
}

/** The Prisma filter for course progress that is due a reminder (published-course check included). */
export function dueProgressWhere(now: Date): Prisma.CourseProgressWhereInput {
  const { inactiveBefore, remindedBefore } = reminderCutoffs(now);
  return {
    status: CourseProgressStatus.IN_PROGRESS,
    completedAt: null,
    updatedAt: { lt: inactiveBefore },
    OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: remindedBefore } }],
    course: { published: true },
  };
}

type ProgressLike = {
  status: CourseProgressStatus;
  completedAt: Date | null;
  updatedAt: Date;
  lastReminderAt: Date | null;
  course: { published: boolean };
};

/** The same rule as dueProgressWhere, for one row (and for tests). */
export function isDueForReminder(progress: ProgressLike, now: Date): boolean {
  const { inactiveBefore, remindedBefore } = reminderCutoffs(now);
  return (
    progress.status === CourseProgressStatus.IN_PROGRESS &&
    progress.completedAt === null &&
    progress.course.published &&
    progress.updatedAt < inactiveBefore &&
    (progress.lastReminderAt === null || progress.lastReminderAt < remindedBefore)
  );
}

export type ReminderCourse = { title: string; slug: string };

/** One learner's reminder: their due courses, each with a Continue link. */
export function buildReminderEmail(input: {
  name: string;
  courses: ReminderCourse[];
  origin: string;
  unsubscribeUrl: string;
}) {
  const origin = input.origin.replace(/\/+$/, "");
  const courseUrl = (course: ReminderCourse) =>
    `${origin}/courses/${encodeURIComponent(course.slug)}`;
  const [first] = input.courses;
  const single = input.courses.length === 1;
  const subject = single
    ? `Pick up where you left off: ${first.title}`
    : `You have ${input.courses.length} unfinished courses on ${EMAIL_BRAND}`;

  const rendered = renderEmail({
    heading: "Pick up where you left off",
    paragraphs: single
      ? [
          `Hi ${input.name}, you started ${first.title} on ${EMAIL_BRAND} but haven't finished it yet. You can carry on from where you stopped.`,
        ]
      : [
          `Hi ${input.name}, you started these courses on ${EMAIL_BRAND} but haven't finished them yet. You can carry on from where you stopped:`,
          {
            items: input.courses.map((course) => ({
              text: course.title,
              link: { label: "Continue", href: courseUrl(course) },
            })),
          },
        ],
    button: single
      ? { label: "Continue", href: courseUrl(first) }
      : { label: "Go to your dashboard", href: `${origin}/dashboard` },
    footer: [
      `You're getting this email because you started a course on ${EMAIL_BRAND} and reminder emails are on for your account. We remind you about a course at most once every ${REMIND_EVERY_DAYS} days.`,
    ],
    footerLinks: [
      { label: "Unsubscribe from reminders", href: input.unsubscribeUrl },
      { label: "Email settings on your profile", href: `${origin}/profile` },
    ],
  });
  return { subject, ...rendered };
}

/** Whether a cron request may run; CRON_SECRET unset means scheduled jobs are switched off. */
export function checkCronAuthorization(
  authorization: string | null,
  secret: string | undefined,
): "ok" | "unauthorized" | "disabled" {
  if (!secret) return "disabled";
  const given = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  // Hash both sides so the comparison is constant-time whatever the lengths.
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return given && timingSafeEqual(digest(given), digest(secret)) ? "ok" : "unauthorized";
}

export type ReminderRunResult = {
  /** Learners with something due in this batch. */
  learners: number;
  sent: number;
  failed: number;
  /** Learners another run had already claimed. */
  skipped: number;
  /** More learners were due than BATCH_SIZE; the next run picks them up. */
  more: boolean;
};

type SendFn = (message: {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}) => Promise<unknown>;

/**
 * Sends one run's reminders. Each learner's due rows are claimed (lastReminderAt set, with the
 * rule re-checked) before sending, so overlapping runs can't email twice; if sending fails the
 * claim is undone and they are tried again next run. lastReminderAt is written with raw SQL so
 * the row's updatedAt, which is the learner's last activity, isn't touched.
 */
export async function sendDueReminders(options: {
  now?: Date;
  origin: string;
  batchSize?: number;
  send?: SendFn;
}): Promise<ReminderRunResult> {
  // Imported here so the helpers above can be unit-tested without a database.
  const { prisma } = await import("@/lib/prisma");
  const send = options.send ?? (await import("@/lib/email")).sendEmail;
  const now = options.now ?? new Date();
  const batchSize = options.batchSize ?? BATCH_SIZE;
  const { remindedBefore } = reminderCutoffs(now);
  const due = dueProgressWhere(now);

  const learners = await prisma.user.findMany({
    where: { emailReminders: true, courseProgress: { some: due } },
    orderBy: { id: "asc" },
    take: batchSize + 1,
    select: {
      id: true,
      name: true,
      email: true,
      courseProgress: {
        where: due,
        orderBy: { updatedAt: "desc" },
        select: { id: true, lastReminderAt: true, course: { select: { title: true, slug: true } } },
      },
    },
  });

  const result: ReminderRunResult = {
    learners: Math.min(learners.length, batchSize),
    sent: 0,
    failed: 0,
    skipped: 0,
    more: learners.length > batchSize,
  };

  for (const learner of learners.slice(0, batchSize)) {
    const ids = learner.courseProgress.map((row) => row.id);
    const claimed = await prisma.$queryRaw<{ id: string }[]>`
      UPDATE "CourseProgress" SET "lastReminderAt" = ${now}
      WHERE "id" IN (${Prisma.join(ids)})
        AND ("lastReminderAt" IS NULL OR "lastReminderAt" < ${remindedBefore})
      RETURNING "id"`;
    const claimedIds = new Set(claimed.map((row) => row.id));
    const rows = learner.courseProgress.filter((row) => claimedIds.has(row.id));
    if (rows.length === 0) {
      result.skipped += 1;
      continue;
    }

    try {
      const link = unsubscribeUrl(options.origin, createUnsubscribeToken(learner.id));
      const message = buildReminderEmail({
        name: learner.name,
        courses: rows.map((row) => row.course),
        origin: options.origin,
        unsubscribeUrl: link,
      });
      await send({ to: learner.email, ...message, headers: listUnsubscribeHeaders(link) });
      result.sent += 1;
    } catch (error) {
      result.failed += 1;
      logger.error("Reminder email failed", { userId: learner.id, error });
      for (const row of rows) {
        await prisma.$executeRaw`
          UPDATE "CourseProgress" SET "lastReminderAt" = ${row.lastReminderAt}
          WHERE "id" = ${row.id} AND "lastReminderAt" = ${now}`;
      }
    }
  }

  return result;
}
