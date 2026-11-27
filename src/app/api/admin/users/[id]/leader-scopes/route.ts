import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, leaderScopeSummary, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import {
  leaderScopeInputSchema,
  sameScope,
  scopeLabelWithDistrict,
  validateLeaderScope,
} from "@/lib/leader-scopes";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const log = logger.child({ route: "/api/admin/users/[id]/leader-scopes", method: "POST" });

/**
 * POST /api/admin/users/:id/leader-scopes: makes the person an Area Director, Division Director or
 * district leader for a place (src/lib/leader-scopes.ts), which opens the read-only leader view
 * (/leader) for that place. Audited. The same scope twice is refused (409).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = leaderScopeInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose a level and a place." },
      { status: 400 },
    );
  }
  const validation = validateLeaderScope(parsed.data);
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 });
  const { scope } = validation;

  const { id: userId } = await params;
  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });
    if (!user) return { status: 404 as const, error: "User not found" };
    const actor = await findActor(tx, admin.id);
    if (!actor) return { status: 403 as const, error: "Forbidden" };

    const existing = await tx.leaderScope.findMany({
      where: { userId },
      select: { level: true, district: true, division: true, area: true },
    });
    if (existing.some((item) => sameScope(item, scope))) {
      return { status: 409 as const, error: "They already have this leader access." };
    }

    const created = await tx.leaderScope.create({
      data: { userId, ...scope, createdById: actor.id },
      select: { id: true, level: true, district: true, division: true, area: true },
    });
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.leaderScopeGrant,
      targetUserId: user.id,
      summary: leaderScopeSummary({
        user,
        scopeLabel: scopeLabelWithDistrict(scope),
        granted: true,
      }),
    });
    return { status: 201 as const, scope: created };
  });

  if (result.status !== 201) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  log.info("Leader scope granted", { userId, level: scope.level, district: scope.district });
  return NextResponse.json(result.scope, { status: 201 });
}
