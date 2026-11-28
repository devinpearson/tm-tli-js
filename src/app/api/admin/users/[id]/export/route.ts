import { NextResponse } from "next/server";

import { loadAccountExport } from "@/lib/account-data";
import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, personLabel, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { adminExportFilename } from "@/lib/legal";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

/**
 * GET /api/admin/users/:id/export: a member's data for a POPIA request made to the district
 * (backlog 8.6), the same file their profile's "Download my data" gives. Audited, since it hands
 * an admin everything about someone.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const now = new Date();
  const body = await loadAccountExport(id, now);
  if (!body) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const recorded = await prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, admin.id);
    if (!actor) return false;
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.accountExport,
      targetUserId: id,
      summary: `Downloaded the data of ${personLabel(body.profile)} (member ${body.profile.memberNumber}) for a data request`,
    });
    return true;
  });
  if (!recorded) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  logger.info("Data export downloaded by an admin", {
    route: "/api/admin/users/[id]/export",
    userId: id,
    adminId: admin.id,
  });
  return new NextResponse(`${JSON.stringify(body, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${adminExportFilename(body.profile.memberNumber, now)}"`,
      "Cache-Control": "no-store",
    },
  });
}
