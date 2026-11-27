/**
 * The scheduled publishing job: applies the publish and unpublish dates that are due
 * (scheduledPublishChanges in src/lib/course-schedule.ts). Run hourly by the server's cron through
 * POST /api/cron/publish.
 *
 * Each course is changed in its own transaction with its audit entry (no actor: the job). The
 * update only matches while the course still has the dates that were read, so two runs at once,
 * or an admin changing the schedule meanwhile, never apply a change twice.
 */

import { AUDIT_ACTIONS, systemAuditEntryData } from "@/lib/audit";
import {
  type ScheduledChange,
  scheduledChangeSummary,
  scheduledPublishChanges,
} from "@/lib/course-schedule";
import { prisma } from "@/lib/prisma";
import { getTimeZone } from "@/lib/training-rounds";

export type ScheduledPublishResult = {
  published: number;
  unpublished: number;
  /** Due dates cleared without a change: the course was already as scheduled. */
  cleared: number;
  /** Publishing due but refused (no lessons); retried on the next run. */
  blocked: string[];
};

export async function runScheduledPublishing(
  now: Date = new Date(),
): Promise<ScheduledPublishResult> {
  const timeZone = getTimeZone();
  const courses = await prisma.course.findMany({
    where: { OR: [{ publishAt: { lte: now } }, { unpublishAt: { lte: now } }] },
    select: {
      id: true,
      title: true,
      published: true,
      publishAt: true,
      unpublishAt: true,
      modules: { select: { _count: { select: { lessons: true } } } },
    },
  });
  const byId = new Map(courses.map((course) => [course.id, course]));
  const changes = scheduledPublishChanges(
    courses.map(({ modules, ...course }) => ({
      ...course,
      lessonCount: modules.reduce((sum, module) => sum + module._count.lessons, 0),
    })),
    now,
  );

  const result: ScheduledPublishResult = { published: 0, unpublished: 0, cleared: 0, blocked: [] };
  for (const change of changes) {
    if (change.action === "blocked") {
      result.blocked.push(change.courseId);
      continue;
    }
    const course = byId.get(change.courseId);
    if (!course) continue;
    const applied = await applyChange(change, course, timeZone);
    if (!applied) continue;
    if (change.action === "publish") result.published += 1;
    else if (change.action === "unpublish") result.unpublished += 1;
    else result.cleared += 1;
  }
  return result;
}

async function applyChange(
  change: ScheduledChange,
  course: { publishAt: Date | null; unpublishAt: Date | null },
  timeZone: string,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.course.updateMany({
      where: { id: change.courseId, publishAt: course.publishAt, unpublishAt: course.unpublishAt },
      data: {
        ...(change.action === "publish" ? { published: true } : {}),
        ...(change.action === "unpublish" ? { published: false } : {}),
        ...(change.clearPublishAt ? { publishAt: null } : {}),
        ...(change.clearUnpublishAt ? { unpublishAt: null } : {}),
      },
    });
    if (count === 0) return false;
    if (change.action === "publish" || change.action === "unpublish") {
      const dueAt = (change.action === "publish" ? course.publishAt : course.unpublishAt) as Date;
      await tx.auditLog.create({
        data: systemAuditEntryData({
          action:
            change.action === "publish"
              ? AUDIT_ACTIONS.courseScheduledPublish
              : AUDIT_ACTIONS.courseScheduledUnpublish,
          courseId: change.courseId,
          summary: scheduledChangeSummary(change, dueAt, timeZone),
        }),
      });
    }
    return true;
  });
}
