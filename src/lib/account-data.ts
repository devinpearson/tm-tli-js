/**
 * A member's data (POPIA requests, backlog 8.6): everything TLI stores about one person, as the
 * profile's "Download my data" gives it and as an admin downloads it for a member who asks by
 * email, and deleting the account, by the member or by an admin. Only the person's own rows, and
 * nothing that names anyone else (so no audit log entries, which describe admins' actions).
 */

import { AUDIT_ACTIONS, personLabel, recordAudit } from "@/lib/audit";
import { accountDeletionSummary, deletionConfirmed, TERMS_VERSION } from "@/lib/legal";
import { prisma } from "@/lib/prisma";

/** The export as a JSON-ready object, or null when the person doesn't exist. */
export async function loadAccountExport(userId: string, now: Date = new Date()) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      memberNumber: true,
      clubNumber: true,
      clubName: true,
      district: true,
      division: true,
      area: true,
      officerRole: true,
      additionalOfficerRoles: true,
      termLabel: true,
      role: true,
      emailReminders: true,
      termsVersion: true,
      termsAcceptedAt: true,
      roleConfirmedAt: true,
      createdAt: true,
      updatedAt: true,
      courseProgress: {
        orderBy: { createdAt: "asc" },
        select: {
          course: { select: { title: true, slug: true } },
          status: true,
          totalPlayedSeconds: true,
          completedAt: true,
          lastReminderAt: true,
          createdAt: true,
          updatedAt: true,
          attestation: { select: { attestedAt: true, statementVersion: true } },
        },
      },
      lessonProgress: {
        orderBy: { updatedAt: "asc" },
        select: {
          lesson: {
            select: { title: true, module: { select: { course: { select: { title: true } } } } },
          },
          playedSeconds: true,
          maxPositionSeconds: true,
          percentComplete: true,
          completed: true,
          updatedAt: true,
        },
      },
      quizAttempts: {
        orderBy: { createdAt: "asc" },
        select: {
          lesson: {
            select: { title: true, module: { select: { course: { select: { title: true } } } } },
          },
          scorePercent: true,
          passed: true,
          answers: true,
          createdAt: true,
        },
      },
      completions: {
        orderBy: { completedAt: "asc" },
        select: {
          courseTitle: true,
          completedAt: true,
          certificateCode: true,
          name: true,
          memberNumber: true,
          clubNumber: true,
          clubName: true,
          district: true,
          division: true,
          area: true,
          officerRole: true,
          additionalOfficerRoles: true,
        },
      },
      uploads: {
        orderBy: { createdAt: "asc" },
        select: { originalName: true, contentType: true, sizeBytes: true, createdAt: true },
      },
    },
  });
  if (!user) return null;

  const { courseProgress, lessonProgress, quizAttempts, completions, uploads, ...profile } = user;
  return {
    exportedAt: now.toISOString(),
    about:
      "Everything TLI Training stores about you. Certificates can be checked at /verify/<certificateCode>.",
    currentTermsVersion: TERMS_VERSION,
    profile,
    courseProgress: courseProgress.map(({ course, ...row }) => ({
      course: course.title,
      courseSlug: course.slug,
      ...row,
    })),
    lessonProgress: lessonProgress.map(({ lesson, ...row }) => ({
      course: lesson.module.course.title,
      lesson: lesson.title,
      ...row,
    })),
    quizAttempts: quizAttempts.map(({ lesson, ...row }) => ({
      course: lesson.module.course.title,
      lesson: lesson.title,
      ...row,
    })),
    completions,
    // Files this person uploaded as an admin (lesson videos, captions, handouts).
    uploads,
  };
}

export type AccountDeletionResult =
  | { status: 200 }
  | { status: 400 | 404 | 409 }
  /** An admin tried to delete their own account here rather than from their profile. */
  | { status: 422 };

/**
 * Deletes a User; its progress, quiz attempts, completions (so certificate verify links stop
 * working) and sign-in records go with it through the schema's cascades. Audit entries the person
 * wrote as an admin keep the name they were written with, and uploads they made stay, without an
 * uploader. The deletion itself is audited, by the person or by the admin who did it for them.
 *
 * `confirmEmail` must be the person's email, typed. The last admin can't be deleted.
 */
export async function deleteAccount(input: {
  userId: string;
  confirmEmail: string | null | undefined;
  /** The admin deleting it at the member's request; absent when the member deletes their own. */
  byAdminId?: string;
}): Promise<AccountDeletionResult> {
  if (input.byAdminId && input.byAdminId === input.userId) return { status: 422 };
  // Count and delete together so the last two admins can't both go at once.
  return prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: input.userId },
        select: {
          id: true,
          name: true,
          email: true,
          memberNumber: true,
          role: true,
          _count: { select: { completions: true } },
        },
      });
      if (!user) return { status: 404 as const };
      if (!deletionConfirmed(input.confirmEmail, user.email)) return { status: 400 as const };
      const admin = input.byAdminId
        ? await tx.user.findUnique({
            where: { id: input.byAdminId },
            select: { id: true, name: true, email: true, role: true },
          })
        : null;
      if (input.byAdminId && admin?.role !== "ADMIN") return { status: 404 as const };

      if (user.role === "ADMIN") {
        const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
        if (adminCount <= 1) return { status: 409 as const };
      }

      await recordAudit(tx, {
        actor: admin ?? user,
        action: AUDIT_ACTIONS.accountDelete,
        targetUserId: user.id,
        summary: accountDeletionSummary({
          person: personLabel(user),
          memberNumber: user.memberNumber,
          completions: user._count.completions,
          byAdmin: admin ? personLabel(admin) : undefined,
        }),
      });
      await tx.user.delete({ where: { id: user.id } });
      return { status: 200 as const };
    },
    { isolationLevel: "Serializable" },
  );
}
