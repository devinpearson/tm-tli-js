import { NextResponse } from "next/server";

import { z } from "zod";

import { deleteAccount } from "@/lib/account-data";
import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { getClub, resolveClubSelection } from "@/lib/clubs";
import { DELETION_MESSAGES } from "@/lib/legal";
import { logger } from "@/lib/logger";
import { validateAdditionalOfficerRoles } from "@/lib/officer-roles";
import { prisma } from "@/lib/prisma";
import { adminProfileSchema, type ProfileFields, profileChangeSummary } from "@/lib/user-admin";

const log = logger.child({ route: "/api/admin/users/[id]", method: "PATCH" });

const profileSelect = {
  id: true,
  name: true,
  email: true,
  clubNumber: true,
  clubName: true,
  district: true,
  division: true,
  area: true,
  officerRole: true,
  additionalOfficerRoles: true,
} as const;

/**
 * PATCH /api/admin/users/:id: an admin corrects someone's club and officer roles (after club
 * elections, say). The club is checked like a profile's (resolveClubSelection). Audited with what
 * changed. Past CourseCompletion and TrainingCredit snapshots keep the club and role they were
 * earned under.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = adminProfileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose a club and an officer role." },
      { status: 400 },
    );
  }

  const { id } = await params;
  const current = await prisma.user.findUnique({ where: { id }, select: profileSelect });
  if (!current) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const club = await resolveClubSelection(
    { clubNumber: parsed.data.clubNumber, district: parsed.data.district },
    getClub,
    current,
  );
  if (!club.ok) return NextResponse.json({ error: club.error }, { status: 400 });

  const officerRole = parsed.data.officerRole || null;
  const additional = validateAdditionalOfficerRoles(
    officerRole,
    parsed.data.additionalOfficerRoles ?? (officerRole ? current.additionalOfficerRoles : []),
  );
  if (!additional.ok) return NextResponse.json({ error: additional.error }, { status: 400 });

  const after: ProfileFields = {
    ...club.fields,
    officerRole,
    additionalOfficerRoles: additional.value,
  };

  const result = await prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, admin.id);
    if (!actor) return { status: 403 as const };
    const before = await tx.user.findUnique({ where: { id }, select: profileSelect });
    if (!before) return { status: 404 as const };
    const summary = profileChangeSummary({ user: before, before, after });
    if (!summary) return { status: 200 as const, user: before, changed: false };
    const user = await tx.user.update({ where: { id }, data: after, select: profileSelect });
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.userProfile,
      targetUserId: id,
      summary,
    });
    return { status: 200 as const, user, changed: true };
  });

  if (result.status === 403) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (result.status === 404) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
  if (result.changed) log.info("Profile corrected by an admin", { userId: id });
  return NextResponse.json({ ...result.user, changed: result.changed, verified: club.verified });
}

const deleteSchema = z.object({ confirmEmail: z.string().max(320) });

/**
 * DELETE /api/admin/users/:id: deletes a member's account at their request (a POPIA request made
 * to the district, backlog 8.6). The admin types the member's email to confirm; audited in the
 * admin's name. Admins delete their own account from their profile.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  const result = await deleteAccount({
    userId: id,
    confirmEmail: parsed.success ? parsed.data.confirmEmail : null,
    byAdminId: admin.id,
  });
  const route = "/api/admin/users/[id]";
  switch (result.status) {
    case 200:
      logger.info("Account deleted by an admin", { route, userId: id, adminId: admin.id });
      return NextResponse.json({ success: true });
    case 400:
      return NextResponse.json(
        { error: "Type their email address exactly as it appears on their profile to confirm." },
        { status: 400 },
      );
    case 404:
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    case 409:
      return NextResponse.json({ error: DELETION_MESSAGES.lastAdmin }, { status: 409 });
    case 422:
      return NextResponse.json(
        { error: "Delete your own account from your profile." },
        { status: 400 },
      );
  }
}
