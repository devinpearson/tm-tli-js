/**
 * Telling a course's learners it exists (backlog 9.6). A course aimed at roles (Course.targetRoles)
 * is invisible to the officers who registered before it was published unless they look, so once
 * it's published an admin can email the registered learners in those roles, once.
 *
 * - Who: holders of any target role (main or additional), who haven't opened the course yet,
 *   with reminder emails on (User.emailReminders; the same unsubscribe link turns them off).
 * - Once per course: Course.announcedAt is claimed before sending, so two clicks can't both send;
 *   it's released again if every email failed.
 * - Audited with counts only.
 *
 * The rules and the email are pure and unit-tested; the loaders read and write the database.
 */

import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { firstName } from "@/lib/club-reminders";
import { EMAIL_BRAND, renderEmail } from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import { officerRolesOf, type RoleHolder } from "@/lib/officer-roles";
import { createUnsubscribeToken, listUnsubscribeHeaders, unsubscribeUrl } from "@/lib/unsubscribe";

export type AnnouncementLearner = RoleHolder & {
  id: string;
  name: string;
  email: string;
  emailReminders: boolean;
  /** Has a CourseProgress for the course: opened it already. */
  enrolled: boolean;
};

export type AnnouncementPlan<T extends AnnouncementLearner = AnnouncementLearner> = {
  recipients: (T & { roles: string[] })[];
  /** In a target role but already opened the course. */
  alreadyStarted: number;
  /** In a target role but reminder emails are off. */
  optedOut: number;
};

/** The target roles a learner holds, in the course's order. */
export function matchingRoles(holder: RoleHolder, targetRoles: readonly string[]): string[] {
  const held = new Set(officerRolesOf(holder));
  return targetRoles.filter((role) => held.has(role));
}

/** Who the announcement would go to. */
export function planAnnouncement<T extends AnnouncementLearner>(
  learners: T[],
  targetRoles: readonly string[],
): AnnouncementPlan<T> {
  const plan: AnnouncementPlan<T> = { recipients: [], alreadyStarted: 0, optedOut: 0 };
  for (const learner of learners) {
    const roles = matchingRoles(learner, targetRoles);
    if (roles.length === 0) continue;
    if (learner.enrolled) plan.alreadyStarted += 1;
    else if (!learner.emailReminders) plan.optedOut += 1;
    else plan.recipients.push({ ...learner, roles });
  }
  return plan;
}

/** "Club Treasurers", "Club Presidents and Vice Presidents Education". */
export function rolesAudience(roles: readonly string[]): string {
  const plural = (role: string) => {
    if (role === "Other") return "others";
    if (role.startsWith("Vice President "))
      return role.replace("Vice President ", "Vice Presidents ");
    if (role === "Sergeant at Arms") return "Sergeants at Arms";
    if (role.endsWith("ary")) return `${role.slice(0, -1)}ies`;
    return `${role}s`;
  };
  const names = roles.map(plural);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : (names[0] ?? "");
}

export type AnnouncementCourse = {
  title: string;
  slug: string;
  objectives: string | null;
  officerTraining: boolean;
};

/** The email to one learner. */
export function buildCourseAnnouncementEmail(input: {
  learner: { name: string; roles: string[] };
  course: AnnouncementCourse;
  /** "Counts as officer training for Round 2 if you finish by 28 February 2027." */
  roundLine: string | null;
  senderName: string;
  origin: string;
  unsubscribeUrl: string;
}) {
  const origin = input.origin.replace(/\/+$/, "");
  const asRoles = input.learner.roles.join(" and ");
  const rendered = renderEmail({
    heading: `New on ${EMAIL_BRAND}: ${input.course.title}`,
    paragraphs: [
      `Hi ${firstName(input.learner.name)},`,
      `There's a new course for ${asRoles} on ${EMAIL_BRAND}: ${input.course.title}.`,
      ...(input.course.objectives?.trim() ? [input.course.objectives.trim()] : []),
      ...(input.roundLine ? [input.roundLine] : []),
    ],
    button: { label: "Open the course", href: `${origin}/courses/${input.course.slug}` },
    footer: [
      `${input.senderName} sent this through ${EMAIL_BRAND} because you're registered as ${asRoles}.`,
    ],
    footerLinks: [
      { label: "Unsubscribe from reminders", href: input.unsubscribeUrl },
      { label: "Email settings on your profile", href: `${origin}/profile` },
    ],
  });
  return { subject: `New on ${EMAIL_BRAND}: ${input.course.title}`, ...rendered };
}

/** The audit entry: counts only, not who was emailed. */
export function courseAnnouncementSummary(input: {
  title: string;
  sent: number;
  failed: number;
  alreadyStarted: number;
  optedOut: number;
}): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const extra = [
    input.failed ? `${input.failed} failed` : "",
    input.alreadyStarted ? `${input.alreadyStarted} skipped (already started)` : "",
    input.optedOut ? `${input.optedOut} skipped (reminders off)` : "",
  ].filter(Boolean);
  return `Announced "${input.title}" to ${plural(input.sent, "learner")}.${extra.length ? ` ${extra.join(", ")}.` : ""}`;
}

/** Why the course can't be announced now, or null when it can. */
export function announcementBlock(course: {
  published: boolean;
  targetRoles: readonly string[];
  announcedAt: Date | null;
}): "no_roles" | "draft" | "announced" | null {
  if (course.targetRoles.length === 0) return "no_roles";
  if (course.announcedAt) return "announced";
  if (!course.published) return "draft";
  return null;
}

// --- Database --------------------------------------------------------------------------------

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

const COURSE_SELECT = {
  id: true,
  title: true,
  slug: true,
  objectives: true,
  officerTraining: true,
  published: true,
  targetRoles: true,
  announcedAt: true,
  announcedByName: true,
} as const;

/** The learners in any of the roles, with whether they've opened the course. */
async function loadLearners(courseId: string, targetRoles: string[]) {
  const prisma = await db();
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { officerRole: { in: targetRoles } },
        { additionalOfficerRoles: { hasSome: targetRoles } },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
      emailReminders: true,
      officerRole: true,
      additionalOfficerRoles: true,
      courseProgress: { where: { courseId }, select: { id: true } },
    },
  });
  return users.map(({ courseProgress, ...user }) => ({
    ...user,
    name: user.name ?? user.email,
    enrolled: courseProgress.length > 0,
  }));
}

/** "Counts as officer training for Round 2 if you finish by 28 February 2027.", when it does. */
async function roundLineFor(course: { officerTraining: boolean }): Promise<string | null> {
  if (!course.officerTraining) return null;
  const { formatRoundDate, getCurrentRound } = await import("@/lib/training-rounds");
  const round = await getCurrentRound();
  return round
    ? `It counts as officer training for ${round.name} if you finish by ${formatRoundDate(round.endsOn)}.`
    : null;
}

export type AnnouncementState = {
  block: ReturnType<typeof announcementBlock>;
  /** "Club Treasurers". */
  audience: string;
  recipients: number;
  alreadyStarted: number;
  optedOut: number;
  announcedAt: Date | null;
  announcedByName: string | null;
};

/** What the course editor's card shows. Null when the course doesn't exist. */
export async function loadAnnouncementState(courseId: string): Promise<AnnouncementState | null> {
  const prisma = await db();
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: COURSE_SELECT });
  if (!course) return null;
  const block = announcementBlock(course);
  const plan =
    block === "no_roles" || block === "announced"
      ? { recipients: [], alreadyStarted: 0, optedOut: 0 }
      : planAnnouncement(await loadLearners(course.id, course.targetRoles), course.targetRoles);
  return {
    block,
    audience: rolesAudience(course.targetRoles),
    recipients: plan.recipients.length,
    alreadyStarted: plan.alreadyStarted,
    optedOut: plan.optedOut,
    announcedAt: course.announcedAt,
    announcedByName: course.announcedByName,
  };
}

/** The email the first recipient would get, with a placeholder unsubscribe link. */
export async function previewAnnouncement(
  courseId: string,
  sender: { id: string },
  origin: string,
) {
  const prisma = await db();
  const [course, actor] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: COURSE_SELECT }),
    findActor(prisma, sender.id),
  ]);
  if (!course || !actor) return null;
  const plan = planAnnouncement(
    await loadLearners(course.id, course.targetRoles),
    course.targetRoles,
  );
  const first = plan.recipients[0];
  if (!first) return { block: announcementBlock(course), recipients: 0, message: null };
  const message = buildCourseAnnouncementEmail({
    learner: first,
    course,
    roundLine: await roundLineFor(course),
    senderName: actor.name?.trim() || actor.email,
    origin,
    unsubscribeUrl: `${origin.replace(/\/+$/, "")}/unsubscribe`,
  });
  return {
    block: announcementBlock(course),
    recipients: plan.recipients.length,
    message: { subject: message.subject, text: message.text },
  };
}

type SendFn = (message: {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}) => Promise<unknown>;

export type AnnouncementResult =
  | {
      ok: false;
      reason:
        | "not_found"
        | "sender_missing"
        | "no_roles"
        | "draft"
        | "announced"
        | "no_recipients"
        | "send_failed";
      error: string;
    }
  | { ok: true; sent: number; failed: number; alreadyStarted: number; optedOut: number };

const BLOCK_ERRORS = {
  no_roles: "Choose the roles the course is for first.",
  draft: "Publish the course first.",
  announced: "This course has already been announced.",
} as const;

/** Emails the course's learners once (see the module comment). */
export async function sendCourseAnnouncement(options: {
  courseId: string;
  sender: { id: string };
  origin: string;
  now?: Date;
  send?: SendFn;
}): Promise<AnnouncementResult> {
  const now = options.now ?? new Date();
  const prisma = await db();
  const sender = await findActor(prisma, options.sender.id);
  if (!sender) return { ok: false, reason: "sender_missing", error: "Your account wasn't found." };
  const senderName = sender.name?.trim() || sender.email;
  const course = await prisma.course.findUnique({
    where: { id: options.courseId },
    select: COURSE_SELECT,
  });
  if (!course) return { ok: false, reason: "not_found", error: "Course not found." };
  const block = announcementBlock(course);
  if (block) return { ok: false, reason: block, error: BLOCK_ERRORS[block] };

  const plan = planAnnouncement(
    await loadLearners(course.id, course.targetRoles),
    course.targetRoles,
  );
  if (plan.recipients.length === 0) {
    return {
      ok: false,
      reason: "no_recipients",
      error:
        "Nobody to email: everyone in these roles has started the course or turned reminders off.",
    };
  }

  // Claim the announcement first, so a second click (or a second admin) can't send it again.
  const { count } = await prisma.course.updateMany({
    where: { id: course.id, announcedAt: null, published: true },
    data: { announcedAt: now, announcedByName: senderName },
  });
  if (count === 0) {
    return { ok: false, reason: "announced", error: BLOCK_ERRORS.announced };
  }

  const roundLine = await roundLineFor(course);
  const send = options.send ?? (await import("@/lib/email")).sendEmail;
  let sent = 0;
  let failed = 0;
  for (const learner of plan.recipients) {
    try {
      const link = unsubscribeUrl(options.origin, createUnsubscribeToken(learner.id));
      const message = buildCourseAnnouncementEmail({
        learner,
        course,
        roundLine,
        senderName,
        origin: options.origin,
        unsubscribeUrl: link,
      });
      await send({ to: learner.email, ...message, headers: listUnsubscribeHeaders(link) });
      sent += 1;
    } catch (error) {
      failed += 1;
      logger.error("Course announcement email failed", { userId: learner.id, error });
    }
  }

  if (sent === 0) {
    await prisma.course.update({
      where: { id: course.id },
      data: { announcedAt: null, announcedByName: null },
    });
    return { ok: false, reason: "send_failed", error: "The emails couldn't be sent. Try again." };
  }
  await recordAudit(prisma, {
    actor: sender,
    action: AUDIT_ACTIONS.courseAnnounce,
    courseId: course.id,
    summary: courseAnnouncementSummary({
      title: course.title,
      sent,
      failed,
      alreadyStarted: plan.alreadyStarted,
      optedOut: plan.optedOut,
    }),
  });
  return { ok: true, sent, failed, alreadyStarted: plan.alreadyStarted, optedOut: plan.optedOut };
}
