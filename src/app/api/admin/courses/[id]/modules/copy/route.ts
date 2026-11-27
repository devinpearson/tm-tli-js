import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { COPY_INCLUDE, copyModuleInto, countContent, moduleCopySummary } from "@/lib/course-copy";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({ moduleId: z.string().min(1) });

/**
 * POST /api/admin/courses/[id]/modules/copy with `{ moduleId }`: copies a module of any course,
 * with its lessons and quizzes, to the end of this course (src/lib/course-copy.ts explains why
 * modules are copied rather than shared). Audited. Answers the new module with its lessons (201).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id: courseId } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a module to copy." }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const actor = await findActor(tx, admin.id);
      if (!actor) return { status: 403 as const, error: "Forbidden" };
      const target = await tx.course.findUnique({
        where: { id: courseId },
        select: { id: true, title: true },
      });
      if (!target) return { status: 404 as const, error: "This course no longer exists." };
      const source = await tx.module.findUnique({
        where: { id: parsed.data.moduleId },
        include: { ...COPY_INCLUDE, course: { select: { title: true } } },
      });
      if (!source) {
        return { status: 404 as const, error: "That module no longer exists. Reload the page." };
      }

      const { course: sourceCourse, ...sourceModule } = source;
      const created = await copyModuleInto(tx, sourceModule, target.id);
      await recordAudit(tx, {
        actor,
        action: AUDIT_ACTIONS.moduleCopy,
        courseId: target.id,
        summary: moduleCopySummary({
          moduleTitle: source.title,
          sourceCourseTitle: sourceCourse.title,
          targetCourseTitle: target.title,
          counts: countContent([sourceModule]),
        }),
      });
      return { status: 201 as const, module: created };
    });

    if (result.status !== 201) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.module, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to copy the module" }, { status: 500 });
  }
}
