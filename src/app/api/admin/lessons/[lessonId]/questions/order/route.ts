import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { isSameIdSet, REORDER_CONFLICT_MESSAGE } from "@/lib/course-editing";
import { prisma } from "@/lib/prisma";

const orderSchema = z.object({ ids: z.array(z.string().min(1)).max(500) });

/** Puts the quiz's questions in the order given: `{ ids: [questionId, …] }`, every one once. */
export async function PUT(request: Request, { params }: { params: Promise<{ lessonId: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { lessonId } = await params;
  const parsed = orderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Send the question ids in their new order." },
      { status: 400 },
    );
  }
  const { ids } = parsed.data;

  const ok = await prisma.$transaction(async (tx) => {
    const questions = await tx.quizQuestion.findMany({ where: { lessonId }, select: { id: true } });
    if (
      !isSameIdSet(
        questions.map((item) => item.id),
        ids,
      )
    ) {
      return false;
    }
    for (const [sortOrder, id] of ids.entries()) {
      await tx.quizQuestion.update({ where: { id }, data: { sortOrder } });
    }
    return true;
  });

  if (!ok) return NextResponse.json({ error: REORDER_CONFLICT_MESSAGE }, { status: 409 });
  return NextResponse.json({ ids });
}
