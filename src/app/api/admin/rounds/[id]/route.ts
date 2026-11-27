import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { roundInputSchema, roundSaveFailure, saveRound } from "@/lib/training-rounds";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const parsed = roundInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Send a name, a first day and a last day." },
      { status: 400 },
    );
  }

  try {
    const result = await saveRound(parsed.data, id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result.round);
  } catch (error) {
    const failure = roundSaveFailure(error);
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

/**
 * Deleting a round only removes its dates; completions are kept and still show in other reports.
 * A round with in-person training credits is refused (409) until they're removed, so audited
 * credits never disappear with it.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const credits = await prisma.trainingCredit.count({ where: { roundId: id } });
  if (credits > 0) {
    return NextResponse.json(
      {
        error: `This round has ${credits} in-person training credit${credits === 1 ? "" : "s"}. Remove them from each person's page before deleting the round.`,
      },
      { status: 409 },
    );
  }
  const { count } = await prisma.trainingRound.deleteMany({ where: { id } });
  if (count === 0) {
    return NextResponse.json({ error: "That round no longer exists." }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
