import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { findActor } from "@/lib/audit";
import { auth } from "@/lib/auth";
import {
  countModuleLearners,
  EDITOR_AUDIT_ACTIONS,
  editorAuditData,
  moduleDeleteSummary,
} from "@/lib/course-editing";
import { prisma } from "@/lib/prisma";
import { isBlankOrSafeUrl, safeUrlError } from "@/lib/safe-url";

const moduleSchema = z.object({
  title: z.string().trim().min(1, "Module title is required").optional(),
  description: z.string().nullable().optional(),
  resourceUrl: z
    .string()
    .trim()
    .refine(isBlankOrSafeUrl, safeUrlError("File URL"))
    .nullable()
    .optional(),
  resourceLabel: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { moduleId } = await params;

  try {
    const body = await request.json();
    const data = moduleSchema.parse(body);

    const moduleRecord = await prisma.module.update({
      where: { id: moduleId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined
          ? { description: data.description?.trim() || null }
          : {}),
        ...(data.resourceUrl !== undefined
          ? { resourceUrl: data.resourceUrl?.trim() || null }
          : {}),
        ...(data.resourceLabel !== undefined
          ? { resourceLabel: data.resourceLabel?.trim() || null }
          : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      },
    });

    return NextResponse.json(moduleRecord);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid module data" },
        { status: 400 },
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return NextResponse.json({ error: "This module no longer exists." }, { status: 404 });
    }
    return NextResponse.json({ error: "Unable to update module" }, { status: 500 });
  }
}

/**
 * Deletes the module with its lessons and learners' progress on them. Recorded in the audit log,
 * since it removes other people's progress.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { moduleId } = await params;

  const result = await prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, admin.id);
    const moduleRecord = await tx.module.findUnique({
      where: { id: moduleId },
      select: {
        id: true,
        title: true,
        courseId: true,
        course: { select: { title: true } },
        _count: { select: { lessons: true } },
      },
    });
    if (!actor) return { status: 403 as const, error: "Forbidden" };
    if (!moduleRecord) return { status: 404 as const, error: "This module no longer exists." };

    const learners = await countModuleLearners(tx, moduleRecord.id);
    await tx.module.delete({ where: { id: moduleRecord.id } });
    await tx.auditLog.create({
      data: editorAuditData({
        actor,
        action: EDITOR_AUDIT_ACTIONS.moduleDelete,
        courseId: moduleRecord.courseId,
        summary: moduleDeleteSummary({
          courseTitle: moduleRecord.course.title,
          moduleTitle: moduleRecord.title,
          lessons: moduleRecord._count.lessons,
          learners,
        }),
      }),
    });
    return { status: 200 as const };
  });

  if (result.status !== 200) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ success: true });
}
