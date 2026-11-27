import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import {
  copyTitle,
  courseDuplicateSummary,
  duplicateCourse,
  loadCourseForCopy,
} from "@/lib/course-copy";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({
  title: z.string().trim().min(1, "Give the copy a title.").max(200).optional(),
});

/**
 * POST /api/admin/courses/[id]/duplicate: "Duplicate for next year". Creates an unpublished
 * copy of the course with every setting, module, lesson and quiz (src/lib/course-copy.ts), with a
 * free slug made from the title, in one transaction with its audit entry. Learners' progress and
 * completions stay with the original. Answers the new course's id, title and slug (201).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid title" },
      { status: 400 },
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const actor = await findActor(tx, admin.id);
      if (!actor) return { status: 403 as const, error: "Forbidden" };
      const source = await loadCourseForCopy(tx, id);
      if (!source) return { status: 404 as const, error: "This course no longer exists." };

      const title = parsed.data.title ?? copyTitle(source.title);
      const { course, counts } = await duplicateCourse(tx, source, title);
      await recordAudit(tx, {
        actor,
        action: AUDIT_ACTIONS.courseDuplicate,
        courseId: course.id,
        summary: courseDuplicateSummary({
          sourceTitle: source.title,
          title: course.title,
          slug: course.slug,
          counts,
        }),
      });
      return { status: 201 as const, course };
    });

    if (result.status !== 201) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.course, { status: 201 });
  } catch (error) {
    // Another course took the slug between choosing it and saving: trying again picks the next.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(
        { error: "Another course was given that address just now. Try again." },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Unable to duplicate the course" }, { status: 500 });
  }
}
