import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, leaderScopeSummary, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { scopeLabelWithDistrict } from "@/lib/leader-scopes";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const log = logger.child({
  route: "/api/admin/users/[id]/leader-scopes/[scopeId]",
  method: "DELETE",
});

/**
 * DELETE /api/admin/users/:id/leader-scopes/:scopeId: removes one of the person's leader scopes.
 * Audited. It takes effect on their next request: the leader view reads scopes every time.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; scopeId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id: userId, scopeId } = await params;
  const result = await prisma.$transaction(async (tx) => {
    const scope = await tx.leaderScope.findFirst({
      where: { id: scopeId, userId },
      select: {
        id: true,
        level: true,
        district: true,
        division: true,
        area: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (!scope) return { status: 404 as const, error: "This leader access no longer exists." };
    const actor = await findActor(tx, admin.id);
    if (!actor) return { status: 403 as const, error: "Forbidden" };

    await tx.leaderScope.delete({ where: { id: scope.id } });
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.leaderScopeRevoke,
      targetUserId: scope.user.id,
      summary: leaderScopeSummary({
        user: scope.user,
        scopeLabel: scopeLabelWithDistrict(scope),
        granted: false,
      }),
    });
    return { status: 200 as const };
  });

  if (result.status !== 200) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  log.info("Leader scope removed", { userId, scopeId });
  return NextResponse.json({ ok: true });
}
