/**
 * The audit log: admin actions that change someone else's records (resetting a learner's
 * progress, changing a role). Entries keep the actor's name and email as they were, so they stay
 * readable when the account changes or is deleted.
 *
 * Writes take the transaction client of the change they describe, so the change and its entry
 * are saved together or not at all. Prisma is only imported where it's used, so the summaries
 * can be unit-tested without DATABASE_URL.
 */

import type { Prisma } from "@prisma/client";

import { paginate } from "@/lib/reports";

export const AUDIT_PAGE_SIZE = 50;

export const AUDIT_ACTIONS = {
  progressReset: "progress.reset",
  userRole: "user.role",
  // Written by the course editor's delete routes (EDITOR_AUDIT_ACTIONS in src/lib/course-editing.ts).
  courseDelete: "course.delete",
  moduleDelete: "module.delete",
  // Written by the uploads routes (src/app/api/admin/uploads).
  uploadCreate: "upload.create",
  uploadDelete: "upload.delete",
  // Written when someone deletes their own account (src/app/api/account/route.ts).
  accountDelete: "account.delete",
  // Written when an admin downloads a member's data for a data request (backlog 8.6).
  accountExport: "account.export",
  // Written when someone reminds a club's officers about training (src/lib/club-reminders.ts).
  clubReminder: "club.reminder",
  // Written when an admin reminds district leaders to finish their training (src/lib/leader-reminders.ts).
  leaderReminder: "leader.reminder",
  // Written when an admin grants or removes a leader's scope (src/app/api/admin/users/[id]/leader-scopes).
  leaderScopeGrant: "leaderScope.grant",
  leaderScopeRevoke: "leaderScope.revoke",
  // Written when an admin credits someone with officer training done in person, removes a credit,
  // or imports an attendance list (src/lib/training-credits.ts).
  trainingCreditGrant: "trainingCredit.grant",
  trainingCreditRevoke: "trainingCredit.revoke",
  trainingCreditImport: "trainingCredit.import",
  // Written when an admin corrects someone's club or officer role, or merges a duplicate account
  // into theirs (src/lib/user-admin.ts, src/lib/user-merge.ts).
  userProfile: "user.profile",
  userMerge: "user.merge",
  // Written when an admin duplicates a course or copies a module into another course
  // (src/lib/course-copy.ts).
  courseDuplicate: "course.duplicate",
  moduleCopy: "module.copy",
  // Written when an admin emails a course's target roles about it (src/lib/course-announcement.ts).
  courseAnnounce: "course.announce",
  // Written by the scheduled publishing job (src/app/api/cron/publish), with no actor.
  courseScheduledPublish: "course.scheduledPublish",
  courseScheduledUnpublish: "course.scheduledUnpublish",
  // Written when an admin saves a training round's result (src/lib/round-snapshots.ts).
  roundSnapshot: "round.snapshot",
  // Written when an admin or leader adds or deletes a follow-up note on a club (src/lib/club-notes.ts).
  clubNoteAdd: "clubNote.add",
  clubNoteDelete: "clubNote.delete",
  // Written when a leader records, updates or deletes a club visit (src/lib/club-visits.ts).
  clubVisitAdd: "clubVisit.add",
  clubVisitUpdate: "clubVisit.update",
  clubVisitDelete: "clubVisit.delete",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  [AUDIT_ACTIONS.progressReset]: "Progress reset",
  [AUDIT_ACTIONS.userRole]: "Role change",
  [AUDIT_ACTIONS.courseDelete]: "Course deleted",
  [AUDIT_ACTIONS.moduleDelete]: "Module deleted",
  [AUDIT_ACTIONS.uploadCreate]: "File uploaded",
  [AUDIT_ACTIONS.uploadDelete]: "Upload deleted",
  [AUDIT_ACTIONS.accountDelete]: "Account deleted",
  [AUDIT_ACTIONS.accountExport]: "Member's data downloaded",
  [AUDIT_ACTIONS.clubReminder]: "Club reminder sent",
  [AUDIT_ACTIONS.leaderReminder]: "Leader reminder sent",
  [AUDIT_ACTIONS.leaderScopeGrant]: "Leader access granted",
  [AUDIT_ACTIONS.leaderScopeRevoke]: "Leader access removed",
  [AUDIT_ACTIONS.trainingCreditGrant]: "Training credited",
  [AUDIT_ACTIONS.trainingCreditRevoke]: "Training credit removed",
  [AUDIT_ACTIONS.trainingCreditImport]: "Attendance list imported",
  [AUDIT_ACTIONS.userProfile]: "Club or role corrected",
  [AUDIT_ACTIONS.userMerge]: "Accounts merged",
  [AUDIT_ACTIONS.courseDuplicate]: "Course duplicated",
  [AUDIT_ACTIONS.moduleCopy]: "Module copied",
  [AUDIT_ACTIONS.courseAnnounce]: "Course announced",
  [AUDIT_ACTIONS.courseScheduledPublish]: "Course published on schedule",
  [AUDIT_ACTIONS.courseScheduledUnpublish]: "Course unpublished on schedule",
  [AUDIT_ACTIONS.roundSnapshot]: "Round result saved",
  [AUDIT_ACTIONS.clubNoteAdd]: "Club note added",
  [AUDIT_ACTIONS.clubNoteDelete]: "Club note deleted",
  [AUDIT_ACTIONS.clubVisitAdd]: "Club visit recorded",
  [AUDIT_ACTIONS.clubVisitUpdate]: "Club visit updated",
  [AUDIT_ACTIONS.clubVisitDelete]: "Club visit deleted",
};

/** The actor name of entries written by scheduled jobs, which have no account. */
export const SYSTEM_ACTOR_NAME = "TLI (scheduled job)";

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

type Person = { name: string | null; email: string };

/** "Name <email>", or just the email when there's no name. */
export function personLabel(person: Person): string {
  const name = person.name?.trim();
  return name ? `${name} <${person.email}>` : person.email;
}

const ROLE_LABELS: Record<string, string> = { ADMIN: "Admin", LEARNER: "Learner" };

export function progressResetSummary(input: {
  learner: Person;
  courseTitle: string;
  status: string | null;
  percent?: number | null;
  timesCompleted?: number;
}): string {
  const state = input.status
    ? ` (was ${formatState(input.status)}${input.percent == null ? "" : `, ${input.percent}%`})`
    : " (nothing to reset)";
  const kept =
    input.timesCompleted && input.timesCompleted > 0
      ? ` ${input.timesCompleted} earlier completion${input.timesCompleted === 1 ? "" : "s"} kept on record.`
      : "";
  return `Reset ${personLabel(input.learner)}'s progress in "${input.courseTitle}"${state}.${kept}`;
}

function formatState(status: string): string {
  switch (status) {
    case "NOT_STARTED":
      return "not started";
    case "IN_PROGRESS":
      return "in progress";
    case "COMPLETED":
      return "completed";
    default:
      return status.toLowerCase();
  }
}

export function roleChangeSummary(input: { user: Person; from: string; to: string }): string {
  const from = ROLE_LABELS[input.from] ?? input.from;
  const to = ROLE_LABELS[input.to] ?? input.to;
  return `Changed ${personLabel(input.user)} from ${from} to ${to}.`;
}

/** "Gave Ann <ann@…> leader access as Area D01 Director, District 74." */
export function leaderScopeSummary(input: {
  user: Person;
  scopeLabel: string;
  granted: boolean;
}): string {
  return input.granted
    ? `Gave ${personLabel(input.user)} leader access as ${input.scopeLabel}.`
    : `Removed ${personLabel(input.user)}'s leader access as ${input.scopeLabel}.`;
}

export type AuditEntryInput = {
  actor: { id: string } & Person;
  action: AuditAction;
  targetUserId?: string | null;
  courseId?: string | null;
  summary: string;
};

export function auditEntryData(input: AuditEntryInput): Prisma.AuditLogUncheckedCreateInput {
  return {
    actorId: input.actor.id,
    actorName: personLabel(input.actor),
    action: input.action,
    targetUserId: input.targetUserId ?? null,
    courseId: input.courseId ?? null,
    summary: input.summary,
  };
}

/** An entry written by a scheduled job: no actor account. */
export function systemAuditEntryData(input: Omit<AuditEntryInput, "actor">) {
  return {
    actorId: null,
    actorName: SYSTEM_ACTOR_NAME,
    action: input.action,
    targetUserId: input.targetUserId ?? null,
    courseId: input.courseId ?? null,
    summary: input.summary,
  } satisfies Prisma.AuditLogUncheckedCreateInput;
}

/** Writes an entry with the transaction client of the change it records. */
export async function recordAudit(tx: Prisma.TransactionClient, input: AuditEntryInput) {
  return tx.auditLog.create({ data: auditEntryData(input) });
}

/** The actor's name and email now, for the entry. Null when the account is gone. */
export async function findActor(tx: Prisma.TransactionClient, actorId: string) {
  const actor = await tx.user.findUnique({
    where: { id: actorId },
    select: { id: true, name: true, email: true },
  });
  return actor;
}

/** The latest entries, newest first, a page at a time. */
export async function listAuditEntries(page: number, pageSize = AUDIT_PAGE_SIZE) {
  const { prisma } = await import("@/lib/prisma");
  const pagination = paginate(await prisma.auditLog.count(), page, pageSize);
  const entries = await prisma.auditLog.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: pagination.offset,
    take: pagination.pageSize,
  });
  return { entries, pagination };
}
