import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { creditSummary } from "@/lib/training-credits";

const log = logger.child({
  route: "/api/admin/users/[id]/training-credits/[creditId]",
  method: "DELETE",
});

/**
 * DELETE /api/admin/users/:id/training-credits/:creditId: removes an in-person training credit.
 * Audited, with the credit's details, so the audit log keeps what was removed.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; creditId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id: userId, creditId } = await params;
  const result = await prisma.$transaction(async (tx) => {
    const credit = await tx.trainingCredit.findFirst({
      where: { id: creditId, userId },
      select: {
        id: true,
        clubNumber: true,
        clubName: true,
        officerRole: true,
        reason: true,
        round: { select: { name: true } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (!credit) return { status: 404 as const, error: "This training credit no longer exists." };
    const actor = await findActor(tx, admin.id);
    if (!actor) return { status: 403 as const, error: "Forbidden" };

    await tx.trainingCredit.delete({ where: { id: credit.id } });
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.trainingCreditRevoke,
      targetUserId: credit.user.id,
      summary: creditSummary({
        user: credit.user,
        roundName: credit.round.name,
        clubNumber: credit.clubNumber,
        clubName: credit.clubName,
        officerRole: credit.officerRole,
        reason: credit.reason,
        granted: false,
      }),
    });
    return { status: 200 as const };
  });

  if (result.status !== 200) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  log.info("Training credit removed", { userId, creditId });
  return NextResponse.json({ ok: true });
}
