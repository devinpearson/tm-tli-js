import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { isSameIdSet, REORDER_CONFLICT_MESSAGE } from "@/lib/course-editing";
import { prisma } from "@/lib/prisma";

const orderSchema = z.object({ ids: z.array(z.string().min(1)).max(500) });

/** Puts the course's modules in the order given: `{ ids: [moduleId, …] }`, every module once. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id: courseId } = await params;
  const parsed = orderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Send the module ids in their new order." }, { status: 400 });
  }
  const { ids } = parsed.data;

  const result = await prisma.$transaction(async (tx) => {
    const modules = await tx.module.findMany({ where: { courseId }, select: { id: true } });
    if (
      !isSameIdSet(
        modules.map((item) => item.id),
        ids,
      )
    ) {
      return { status: 409 as const };
    }
    for (const [sortOrder, id] of ids.entries()) {
      await tx.module.update({ where: { id }, data: { sortOrder } });
    }
    return { status: 200 as const };
  });

  if (result.status === 409) {
    return NextResponse.json({ error: REORDER_CONFLICT_MESSAGE }, { status: 409 });
  }
  return NextResponse.json({ ids });
}
