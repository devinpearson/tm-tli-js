/**
 * Merging a duplicate account into the one to keep (/admin/users/:id, "Merge another account
 * into this one"). Someone who registered twice (a second email, a typo in the member number)
 * ends up with training split across two accounts; the merge moves everything onto one.
 *
 * planUserMerge is pure and unit-tested: given both accounts' rows it decides what moves, what is
 * combined and what is dropped where only one row may exist:
 *
 * - CourseProgress (one per person per course): the more advanced one is kept (completed beats
 *   in progress beats not started; then the higher percent; then the more recent), with the larger
 *   total watch time. An attestation on the other one moves over when the kept one has none.
 * - LessonProgress (one per person per lesson): combined, keeping the most watched and "completed"
 *   if either was.
 * - TrainingCredit (one per person per round): the kept account's credit stays; the duplicate's
 *   for the same round is dropped.
 * - LeaderScope: moved, except a scope the kept account already has.
 * - Everything else moves as it is: completions (certificate codes stay valid), quiz attempts,
 *   uploads, audit entries (by or about the duplicate), club reminders and credits they granted.
 *
 * mergeUsers runs the plan in one transaction, writes one audit entry and deletes the duplicate
 * (its Auth.js accounts and sessions go with it; its sign-in tokens and any pending registration
 * for its email are removed). Past CourseCompletion and TrainingCredit snapshots are not changed.
 */

import type { CourseProgressStatus, Prisma, Role } from "@prisma/client";

import { AUDIT_ACTIONS, findActor, personLabel, recordAudit } from "@/lib/audit";
import { getLessonPercent } from "@/lib/courses";
import { type LeaderScopeFields, sameScope } from "@/lib/leader-scopes";

export type MergeUser = {
  id: string;
  name: string;
  email: string;
  memberNumber: string;
  role: Role;
};

export type MergeCourseProgress = {
  id: string;
  courseId: string;
  courseTitle: string;
  status: CourseProgressStatus;
  /** The course percent from this account's own lesson progress. */
  percent: number;
  completedAt: Date | null;
  totalPlayedSeconds: number;
  lastReminderAt: Date | null;
  updatedAt: Date;
  attestationId: string | null;
};

export type MergeLessonProgress = {
  id: string;
  lessonId: string;
  playedSeconds: number;
  maxPositionSeconds: number;
  percentComplete: number;
  completed: boolean;
};

export type MergeCredit = { id: string; roundId: string; roundName: string };

export type MergeScope = LeaderScopeFields & { id: string };

export type MergeSide = {
  user: MergeUser;
  courseProgress: MergeCourseProgress[];
  lessonProgress: MergeLessonProgress[];
  trainingCredits: MergeCredit[];
  leaderScopes: MergeScope[];
  /** Rows that simply move to the kept account. */
  completions: number;
  quizAttempts: number;
  uploads: number;
};

export type MergeRefusal = "SAME_ACCOUNT" | "DUPLICATE_IS_ADMIN";

export const MERGE_REFUSAL_MESSAGES: Record<MergeRefusal, string> = {
  SAME_ACCOUNT: "An account can't be merged into itself. Choose the duplicate account.",
  DUPLICATE_IS_ADMIN:
    "The duplicate is an admin. Make it a learner first (or merge the other way round), so admin access isn't removed by a merge.",
};

export type CourseConflict = {
  courseId: string;
  courseTitle: string;
  /** Which account's progress is kept. */
  winner: "keep" | "duplicate";
  winnerId: string;
  loserId: string;
  keptStatus: CourseProgressStatus;
  droppedStatus: CourseProgressStatus;
  /** Written to the kept row once it belongs to the kept account. */
  update: { totalPlayedSeconds: number; lastReminderAt: Date | null };
  /** The loser's attestation, moved to the winner because the winner has none. */
  moveAttestationId: string | null;
};

export type LessonConflict = {
  keepId: string;
  dropId: string;
  /** Null when the kept row already has the best of both. */
  update: Pick<
    MergeLessonProgress,
    "playedSeconds" | "maxPositionSeconds" | "percentComplete" | "completed"
  > | null;
};

export type MergePlan = {
  courseProgress: { move: string[]; conflicts: CourseConflict[] };
  lessonProgress: { move: string[]; conflicts: LessonConflict[] };
  trainingCredits: { move: string[]; drop: MergeCredit[] };
  leaderScopes: { move: string[]; drop: string[] };
  completions: number;
  quizAttempts: number;
  uploads: number;
};

const STATUS_RANK: Record<CourseProgressStatus, number> = {
  NOT_STARTED: 0,
  IN_PROGRESS: 1,
  COMPLETED: 2,
};

function time(date: Date | null | undefined): number {
  return date ? date.getTime() : 0;
}

/**
 * Positive when `a` is the more advanced progress: completed beats in progress beats not started;
 * then the higher percent; then the more recently completed or touched. Ties go to `b`.
 */
export function compareProgress(a: MergeCourseProgress, b: MergeCourseProgress): number {
  return (
    STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
    a.percent - b.percent ||
    time(a.completedAt) - time(b.completedAt) ||
    time(a.updatedAt) - time(b.updatedAt)
  );
}

function maxDate(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

export function refuseMerge(keep: MergeUser, duplicate: MergeUser): MergeRefusal | null {
  if (keep.id === duplicate.id) return "SAME_ACCOUNT";
  if (duplicate.role === "ADMIN") return "DUPLICATE_IS_ADMIN";
  return null;
}

/** What merging `duplicate` into `keep` does. Call refuseMerge first. */
export function planUserMerge(keep: MergeSide, duplicate: MergeSide): MergePlan {
  const keepCourses = new Map(keep.courseProgress.map((row) => [row.courseId, row]));
  const courseProgress: MergePlan["courseProgress"] = { move: [], conflicts: [] };
  for (const theirs of duplicate.courseProgress) {
    const ours = keepCourses.get(theirs.courseId);
    if (!ours) {
      courseProgress.move.push(theirs.id);
      continue;
    }
    // Ties keep the kept account's row.
    const duplicateWins = compareProgress(theirs, ours) > 0;
    const [winner, loser] = duplicateWins ? [theirs, ours] : [ours, theirs];
    courseProgress.conflicts.push({
      courseId: theirs.courseId,
      courseTitle: ours.courseTitle,
      winner: duplicateWins ? "duplicate" : "keep",
      winnerId: winner.id,
      loserId: loser.id,
      keptStatus: winner.status,
      droppedStatus: loser.status,
      update: {
        totalPlayedSeconds: Math.max(winner.totalPlayedSeconds, loser.totalPlayedSeconds),
        lastReminderAt: maxDate(winner.lastReminderAt, loser.lastReminderAt),
      },
      moveAttestationId: !winner.attestationId && loser.attestationId ? loser.attestationId : null,
    });
  }

  const keepLessons = new Map(keep.lessonProgress.map((row) => [row.lessonId, row]));
  const lessonProgress: MergePlan["lessonProgress"] = { move: [], conflicts: [] };
  for (const theirs of duplicate.lessonProgress) {
    const ours = keepLessons.get(theirs.lessonId);
    if (!ours) {
      lessonProgress.move.push(theirs.id);
      continue;
    }
    const combined = {
      playedSeconds: Math.max(ours.playedSeconds, theirs.playedSeconds),
      maxPositionSeconds: Math.max(ours.maxPositionSeconds, theirs.maxPositionSeconds),
      percentComplete: Math.max(ours.percentComplete, theirs.percentComplete),
      completed: ours.completed || theirs.completed,
    };
    const unchanged =
      combined.playedSeconds === ours.playedSeconds &&
      combined.maxPositionSeconds === ours.maxPositionSeconds &&
      combined.percentComplete === ours.percentComplete &&
      combined.completed === ours.completed;
    lessonProgress.conflicts.push({
      keepId: ours.id,
      dropId: theirs.id,
      update: unchanged ? null : combined,
    });
  }

  const keepRounds = new Set(keep.trainingCredits.map((credit) => credit.roundId));
  const trainingCredits: MergePlan["trainingCredits"] = { move: [], drop: [] };
  for (const credit of duplicate.trainingCredits) {
    if (keepRounds.has(credit.roundId)) trainingCredits.drop.push(credit);
    else trainingCredits.move.push(credit.id);
  }

  const leaderScopes: MergePlan["leaderScopes"] = { move: [], drop: [] };
  const kept: LeaderScopeFields[] = [...keep.leaderScopes];
  for (const scope of duplicate.leaderScopes) {
    if (kept.some((other) => sameScope(other, scope))) {
      leaderScopes.drop.push(scope.id);
    } else {
      leaderScopes.move.push(scope.id);
      kept.push(scope);
    }
  }

  return {
    courseProgress,
    lessonProgress,
    trainingCredits,
    leaderScopes,
    completions: duplicate.completions,
    quizAttempts: duplicate.quizAttempts,
    uploads: duplicate.uploads,
  };
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The plan in numbers, for the preview and the audit entry. */
export function mergeCounts(plan: MergePlan) {
  return {
    courses:
      plan.courseProgress.move.length +
      plan.courseProgress.conflicts.filter((conflict) => conflict.winner === "duplicate").length,
    courseConflicts: plan.courseProgress.conflicts.length,
    lessons: plan.lessonProgress.move.length,
    lessonsCombined: plan.lessonProgress.conflicts.length,
    completions: plan.completions,
    quizAttempts: plan.quizAttempts,
    trainingCredits: plan.trainingCredits.move.length,
    trainingCreditsDropped: plan.trainingCredits.drop.length,
    leaderScopes: plan.leaderScopes.move.length,
    leaderScopesDropped: plan.leaderScopes.drop.length,
    uploads: plan.uploads,
  };
}

/**
 * The audit summary. It names the removed account in full (name, email, member number), since
 * that account no longer exists to look up.
 */
export function mergeSummary(input: {
  keep: Pick<MergeUser, "name" | "email" | "memberNumber">;
  duplicate: Pick<MergeUser, "name" | "email" | "memberNumber">;
  plan: MergePlan;
}): string {
  const counts = mergeCounts(input.plan);
  const moved = [
    count(counts.completions, "completion"),
    count(counts.courses, "course progress", "course progresses"),
    count(counts.lessons, "lesson progress", "lesson progresses"),
    count(counts.quizAttempts, "quiz attempt"),
    count(counts.trainingCredits, "training credit"),
    count(counts.leaderScopes, "leader scope"),
    count(counts.uploads, "upload"),
  ].join(", ");
  const resolved: string[] = [];
  if (counts.courseConflicts > 0) {
    resolved.push(
      `kept the more advanced progress in ${count(counts.courseConflicts, "course")} both had`,
    );
  }
  if (counts.lessonsCombined > 0) {
    resolved.push(`combined ${count(counts.lessonsCombined, "lesson")} both had`);
  }
  if (counts.trainingCreditsDropped > 0) {
    const rounds = input.plan.trainingCredits.drop.map((credit) => `“${credit.roundName}”`);
    resolved.push(
      `dropped the duplicate's ${count(counts.trainingCreditsDropped, "training credit")} for ${rounds.join(", ")} (already credited)`,
    );
  }
  if (counts.leaderScopesDropped > 0) {
    resolved.push(`dropped ${count(counts.leaderScopesDropped, "leader scope")} already held`);
  }
  const removed = `${personLabel(input.duplicate)}, member #${input.duplicate.memberNumber}`;
  const kept = `${personLabel(input.keep)}, member #${input.keep.memberNumber}`;
  return `Merged ${removed} into ${kept} and removed the duplicate account. Moved ${moved}.${
    resolved.length > 0 ? ` Also ${resolved.join("; ")}.` : ""
  }`;
}

/** The confirmation is the duplicate's email, typed. */
export function mergeConfirmed(typed: string | null | undefined, duplicate: { email: string }) {
  return !!typed && typed.trim().toLowerCase() === duplicate.email.trim().toLowerCase();
}

// --- Database ------------------------------------------------------------------------------

type Tx = Prisma.TransactionClient;

const mergeUserSelect = {
  id: true,
  name: true,
  email: true,
  memberNumber: true,
  role: true,
} as const;

/** One account's rows, as planUserMerge reads them. Null when there's no such account. */
export async function loadMergeSide(tx: Tx, userId: string): Promise<MergeSide | null> {
  const user = await tx.user.findUnique({ where: { id: userId }, select: mergeUserSelect });
  if (!user) return null;
  const [progress, lessons, credits, scopes, completions, quizAttempts, uploads] =
    await Promise.all([
      tx.courseProgress.findMany({
        where: { userId },
        select: {
          id: true,
          courseId: true,
          status: true,
          completedAt: true,
          totalPlayedSeconds: true,
          lastReminderAt: true,
          updatedAt: true,
          attestation: { select: { id: true } },
          course: {
            select: {
              title: true,
              modules: {
                select: {
                  lessons: {
                    where: { required: true },
                    select: { id: true, type: true, durationSeconds: true },
                  },
                },
              },
            },
          },
        },
      }),
      tx.lessonProgress.findMany({
        where: { userId },
        select: {
          id: true,
          lessonId: true,
          playedSeconds: true,
          maxPositionSeconds: true,
          percentComplete: true,
          completed: true,
        },
      }),
      tx.trainingCredit.findMany({
        where: { userId },
        select: { id: true, roundId: true, round: { select: { name: true } } },
      }),
      tx.leaderScope.findMany({
        where: { userId },
        select: { id: true, level: true, district: true, division: true, area: true },
      }),
      tx.courseCompletion.count({ where: { userId } }),
      tx.quizAttempt.count({ where: { userId } }),
      tx.upload.count({ where: { uploadedById: userId } }),
    ]);

  const lessonMap = new Map(lessons.map((row) => [row.lessonId, row]));
  return {
    user,
    courseProgress: progress.map((row) => {
      const required = row.course.modules.flatMap((module) => module.lessons);
      const percent =
        required.length === 0
          ? 0
          : Math.round(
              required.reduce(
                (sum, lesson) => sum + getLessonPercent(lesson, lessonMap.get(lesson.id)),
                0,
              ) / required.length,
            );
      return {
        id: row.id,
        courseId: row.courseId,
        courseTitle: row.course.title,
        status: row.status,
        percent,
        completedAt: row.completedAt,
        totalPlayedSeconds: row.totalPlayedSeconds,
        lastReminderAt: row.lastReminderAt,
        updatedAt: row.updatedAt,
        attestationId: row.attestation?.id ?? null,
      };
    }),
    lessonProgress: lessons,
    trainingCredits: credits.map((credit) => ({
      id: credit.id,
      roundId: credit.roundId,
      roundName: credit.round.name,
    })),
    leaderScopes: scopes,
    completions,
    quizAttempts,
    uploads,
  };
}

export type MergePreview = {
  keep: MergeUser;
  duplicate: MergeUser;
  counts: ReturnType<typeof mergeCounts>;
  courseConflicts: {
    courseTitle: string;
    winner: "keep" | "duplicate";
    keptStatus: CourseProgressStatus;
    droppedStatus: CourseProgressStatus;
  }[];
  droppedCredits: string[];
};

export type MergeLookup =
  | { ok: true; keep: MergeSide; duplicate: MergeSide; plan: MergePlan }
  | { ok: false; status: 400 | 404 | 409; error: string };

function lookupFailure(
  keep: MergeSide | null,
  duplicate: MergeSide | null,
): Extract<MergeLookup, { ok: false }> | null {
  if (!keep) return { ok: false, status: 404, error: "User not found" };
  if (!duplicate) return { ok: false, status: 404, error: "The duplicate account doesn't exist." };
  const refusal = refuseMerge(keep.user, duplicate.user);
  if (refusal) {
    return {
      ok: false,
      status: refusal === "SAME_ACCOUNT" ? 400 : 409,
      error: MERGE_REFUSAL_MESSAGES[refusal],
    };
  }
  return null;
}

async function lookupMerge(tx: Tx, keepId: string, duplicateId: string): Promise<MergeLookup> {
  const [keep, duplicate] = await Promise.all([
    loadMergeSide(tx, keepId),
    loadMergeSide(tx, duplicateId),
  ]);
  const failure = lookupFailure(keep, duplicate);
  if (failure || !keep || !duplicate) {
    return failure ?? { ok: false, status: 404, error: "User not found" };
  }
  return { ok: true, keep, duplicate, plan: planUserMerge(keep, duplicate) };
}

export function toMergePreview(lookup: Extract<MergeLookup, { ok: true }>): MergePreview {
  return {
    keep: lookup.keep.user,
    duplicate: lookup.duplicate.user,
    counts: mergeCounts(lookup.plan),
    courseConflicts: lookup.plan.courseProgress.conflicts.map((conflict) => ({
      courseTitle: conflict.courseTitle,
      winner: conflict.winner,
      keptStatus: conflict.keptStatus,
      droppedStatus: conflict.droppedStatus,
    })),
    droppedCredits: lookup.plan.trainingCredits.drop.map((credit) => credit.roundName),
  };
}

/** What a merge would do, without changing anything. */
export async function previewMerge(keepId: string, duplicateId: string) {
  const { prisma } = await import("@/lib/prisma");
  return prisma.$transaction((tx) => lookupMerge(tx, keepId, duplicateId));
}

export type MergeResult =
  | { ok: true; preview: MergePreview; summary: string }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string };

export const MERGE_CONFIRMATION_MESSAGE =
  "Type the duplicate account's email address exactly to confirm the merge.";

/**
 * Merges `duplicateId` into `keepId` in one transaction, audited by `actorId`. Both accounts are
 * locked first, so two admins merging the same pair can't interleave.
 */
export async function mergeUsers(input: {
  keepId: string;
  duplicateId: string;
  actorId: string;
  confirm: string;
}): Promise<MergeResult> {
  const { prisma } = await import("@/lib/prisma");
  const { keepId, duplicateId } = input;

  return prisma.$transaction(
    async (tx): Promise<MergeResult> => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id IN (${keepId}, ${duplicateId}) ORDER BY id FOR UPDATE`;
      const lookup = await lookupMerge(tx, keepId, duplicateId);
      if (!lookup.ok) return lookup;
      const { keep, duplicate, plan } = lookup;
      if (!mergeConfirmed(input.confirm, duplicate.user)) {
        return { ok: false, status: 400, error: MERGE_CONFIRMATION_MESSAGE };
      }
      const actor = await findActor(tx, input.actorId);
      if (!actor) return { ok: false, status: 403, error: "Forbidden" };

      // Course progress: moves, then each course both had (loser out before the winner moves in,
      // since a person has one row per course).
      if (plan.courseProgress.move.length > 0) {
        await tx.courseProgress.updateMany({
          where: { id: { in: plan.courseProgress.move } },
          data: { userId: keepId },
        });
      }
      for (const conflict of plan.courseProgress.conflicts) {
        if (conflict.moveAttestationId) {
          await tx.attestation.update({
            where: { id: conflict.moveAttestationId },
            data: { courseProgressId: conflict.winnerId },
          });
        }
        await tx.courseProgress.delete({ where: { id: conflict.loserId } });
        await tx.courseProgress.update({
          where: { id: conflict.winnerId },
          data: { userId: keepId, ...conflict.update },
        });
      }

      // Lesson progress: moves, and the best of both where both had a row.
      if (plan.lessonProgress.move.length > 0) {
        await tx.lessonProgress.updateMany({
          where: { id: { in: plan.lessonProgress.move } },
          data: { userId: keepId },
        });
      }
      for (const conflict of plan.lessonProgress.conflicts) {
        if (conflict.update) {
          await tx.lessonProgress.update({ where: { id: conflict.keepId }, data: conflict.update });
        }
      }
      // The rest of the duplicate's lesson rows (the combined ones) go with the account below.

      if (plan.trainingCredits.move.length > 0) {
        await tx.trainingCredit.updateMany({
          where: { id: { in: plan.trainingCredits.move } },
          data: { userId: keepId },
        });
      }
      if (plan.leaderScopes.move.length > 0) {
        await tx.leaderScope.updateMany({
          where: { id: { in: plan.leaderScopes.move } },
          data: { userId: keepId },
        });
      }

      // Rows that just change hands. Snapshots (names, clubs, roles) are left as they were.
      const moveTo = { userId: keepId };
      await tx.courseCompletion.updateMany({ where: { userId: duplicateId }, data: moveTo });
      await tx.quizAttempt.updateMany({ where: { userId: duplicateId }, data: moveTo });
      await tx.upload.updateMany({
        where: { uploadedById: duplicateId },
        data: { uploadedById: keepId },
      });
      await tx.auditLog.updateMany({ where: { actorId: duplicateId }, data: { actorId: keepId } });
      await tx.auditLog.updateMany({
        where: { targetUserId: duplicateId },
        data: { targetUserId: keepId },
      });
      await tx.clubReminder.updateMany({
        where: { sentById: duplicateId },
        data: { sentById: keepId },
      });
      await tx.trainingCredit.updateMany({
        where: { createdById: duplicateId },
        data: { createdById: keepId },
      });
      await tx.leaderScope.updateMany({
        where: { createdById: duplicateId },
        data: { createdById: keepId },
      });

      const summary = mergeSummary({ keep: keep.user, duplicate: duplicate.user, plan });
      await recordAudit(tx, {
        actor,
        action: AUDIT_ACTIONS.userMerge,
        targetUserId: keepId,
        summary,
      });

      // Sign-in links and a half-finished registration for the duplicate's email would otherwise
      // let it be used again; its Auth.js accounts and sessions cascade with the user, as do the
      // rows planUserMerge dropped (lesson rows combined above, credits and scopes already held).
      const email = duplicate.user.email;
      await tx.verificationToken.deleteMany({
        where: { identifier: { equals: email, mode: "insensitive" } },
      });
      await tx.pendingRegistration.deleteMany({
        where: { email: { equals: email, mode: "insensitive" } },
      });
      await tx.user.delete({ where: { id: duplicateId } });

      return { ok: true, preview: toMergePreview(lookup), summary };
    },
    { timeout: 20_000 },
  );
}
