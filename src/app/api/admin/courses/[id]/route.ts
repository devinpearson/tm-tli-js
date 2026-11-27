import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { findActor } from "@/lib/audit";
import { auth } from "@/lib/auth";
import {
  courseDeleteSummary,
  EDITOR_AUDIT_ACTIONS,
  editorAuditData,
  loadCourseImpact,
} from "@/lib/course-editing";
import { scheduleProblem } from "@/lib/course-schedule";
import { prisma } from "@/lib/prisma";
import { normalizeTargetRoles } from "@/lib/recommendations";
import { slugify } from "@/lib/slugify";

const courseSchema = z.object({
  title: z.string().trim().min(1, "Give the course a title.").optional(),
  slug: z.string().optional(),
  objectives: z.string().optional(),
  estimatedMinutes: z
    .number("Estimated time must be a number of minutes.")
    .int("Estimated time must be a whole number of minutes.")
    .positive("Estimated time must be at least 1 minute.")
    .optional(),
  published: z.boolean().optional(),
  minWatchPercent: z
    .number("The watch requirement must be a number from 1 to 100.")
    .int("The watch requirement must be a whole number from 1 to 100.")
    .min(1, "The watch requirement must be at least 1%.")
    .max(100, "The watch requirement can't be more than 100%.")
    .optional(),
  minTotalPlayedSeconds: z
    .number("Minimum total watch time must be a number of seconds.")
    .int("Minimum total watch time must be a whole number of seconds.")
    .min(0, "Minimum total watch time can't be negative.")
    .nullable()
    .optional(),
  requireAttestation: z.boolean().optional(),
  enforceSequence: z.boolean().optional(),
  officerTraining: z.boolean().optional(),
  /** Officer roles the course is for; an empty list means everyone. */
  targetRoles: z
    .array(z.string(), "Target roles must be a list of officer roles.")
    .transform((roles, context) => {
      const normalized = normalizeTargetRoles(roles);
      if (!normalized) {
        context.addIssue({
          code: "custom",
          message: "Choose target roles from the officer roles list.",
        });
        return z.NEVER;
      }
      return normalized;
    })
    .optional(),
  /** Scheduled publishing (src/lib/course-schedule.ts): an instant (ISO 8601), or null to clear. */
  publishAt: z.iso
    .datetime({ offset: true, error: "Enter the publish date and time." })
    .nullable()
    .optional(),
  unpublishAt: z.iso
    .datetime({ offset: true, error: "Enter the unpublish date and time." })
    .nullable()
    .optional(),
});

function toDate(value: string | null | undefined): Date | null | undefined {
  return value === undefined ? undefined : value === null ? null : new Date(value);
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const course = await prisma.course.findUnique({
    where: { id },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });

  if (!course) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(course);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;

  try {
    const body = await request.json();
    const data = courseSchema.parse(body);

    // The slug only changes when it's sent. A blank slug is made from the title again.
    let slug: string | undefined;
    if (data.slug !== undefined) {
      let title = data.title;
      if (!data.slug.trim() && !title) {
        title = (await prisma.course.findUnique({ where: { id }, select: { title: true } }))?.title;
      }
      slug = slugify(data.slug.trim() || title || "");
      if (!slug) {
        return NextResponse.json(
          { error: "The slug needs at least one letter or number." },
          { status: 400 },
        );
      }
    }

    // The schedule is checked as it will be saved: the dates sent, else the stored ones.
    const publishAt = toDate(data.publishAt);
    const unpublishAt = toDate(data.unpublishAt);
    if (publishAt !== undefined || unpublishAt !== undefined) {
      const stored = await prisma.course.findUnique({
        where: { id },
        select: { publishAt: true, unpublishAt: true },
      });
      if (!stored) {
        return NextResponse.json({ error: "This course no longer exists." }, { status: 404 });
      }
      const problem = scheduleProblem({
        publishAt: publishAt === undefined ? stored.publishAt : publishAt,
        unpublishAt: unpublishAt === undefined ? stored.unpublishAt : unpublishAt,
      });
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    }

    const course = await prisma.course.update({
      where: { id },
      data: {
        ...(data.title ? { title: data.title } : {}),
        ...(slug ? { slug } : {}),
        ...(data.objectives !== undefined ? { objectives: data.objectives.trim() || null } : {}),
        ...(data.estimatedMinutes !== undefined ? { estimatedMinutes: data.estimatedMinutes } : {}),
        ...(data.published !== undefined ? { published: data.published } : {}),
        ...(data.minWatchPercent !== undefined ? { minWatchPercent: data.minWatchPercent } : {}),
        ...(data.minTotalPlayedSeconds !== undefined
          ? { minTotalPlayedSeconds: data.minTotalPlayedSeconds }
          : {}),
        ...(data.requireAttestation !== undefined
          ? { requireAttestation: data.requireAttestation }
          : {}),
        ...(data.enforceSequence !== undefined ? { enforceSequence: data.enforceSequence } : {}),
        ...(data.officerTraining !== undefined ? { officerTraining: data.officerTraining } : {}),
        ...(data.targetRoles !== undefined ? { targetRoles: data.targetRoles } : {}),
        ...(publishAt !== undefined ? { publishAt } : {}),
        ...(unpublishAt !== undefined ? { unpublishAt } : {}),
      },
    });

    return NextResponse.json(course);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid course data" },
        { status: 400 },
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return NextResponse.json(
          { error: "Another course already uses that slug. Choose a different one." },
          { status: 409 },
        );
      }
      if (error.code === "P2025") {
        return NextResponse.json({ error: "This course no longer exists." }, { status: 404 });
      }
    }
    return NextResponse.json({ error: "Unable to update course" }, { status: 500 });
  }
}

/**
 * Deletes the course with its modules, lessons and learners' progress. Completion records stay
 * (CourseCompletion.courseId becomes null) so certificates can still be verified. Recorded in the
 * audit log, since it removes other people's progress.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;

  const result = await prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, admin.id);
    const course = await tx.course.findUnique({ where: { id }, select: { id: true, title: true } });
    if (!actor) return { status: 403 as const, error: "Forbidden" };
    if (!course) return { status: 404 as const, error: "This course no longer exists." };

    const impact = await loadCourseImpact(tx, course.id);
    await tx.course.delete({ where: { id: course.id } });
    await tx.auditLog.create({
      data: editorAuditData({
        actor,
        action: EDITOR_AUDIT_ACTIONS.courseDelete,
        courseId: course.id,
        summary: courseDeleteSummary({ title: course.title, ...impact }),
      }),
    });
    return { status: 200 as const };
  });

  if (result.status !== 200) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ success: true });
}
