import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, personLabel, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { canonicalClubNumber, getClub, resolveClubSelection } from "@/lib/clubs";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { creditInputSchema, creditSummary, validateCreditInput } from "@/lib/training-credits";

const log = logger.child({ route: "/api/admin/users/[id]/training-credits", method: "POST" });

/**
 * POST /api/admin/users/:id/training-credits: credits the person with officer training done in
 * person for a round, as a club officer role of a club (src/lib/training-credits.ts). It counts
 * like an officer-training completion in that round. Audited. A second credit for the same round
 * is refused (409).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = creditInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose a round, a club, a role and a reason." },
      { status: 400 },
    );
  }

  const { id: userId } = await params;
  const [user, round] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        memberNumber: true,
        clubNumber: true,
        clubName: true,
        district: true,
        division: true,
        area: true,
      },
    }),
    prisma.trainingRound.findUnique({ where: { id: parsed.data.roundId } }),
  ]);
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (!round) return NextResponse.json({ error: "That round no longer exists." }, { status: 404 });

  const validation = validateCreditInput(parsed.data, round);
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 });
  const { clubNumber, officerRole, reason, trainedOn } = validation.value;

  // The club as the profile has it when it's the same club; otherwise looked up, as on a profile.
  const profileClub = {
    clubNumber: canonicalClubNumber(user.clubNumber),
    clubName: user.clubName,
    district: user.district,
    division: user.division,
    area: user.area,
  };
  const club =
    profileClub.clubNumber === clubNumber
      ? { ok: true as const, fields: profileClub }
      : await resolveClubSelection({ clubNumber, district: user.district }, getClub);
  if (!club.ok) return NextResponse.json({ error: club.error }, { status: 400 });

  const alreadyCredited = {
    status: 409 as const,
    error: `${user.name} is already credited for “${round.name}”. Remove that credit first to change it.`,
  };
  const result = await prisma
    .$transaction(async (tx) => {
      const actor = await findActor(tx, admin.id);
      if (!actor) return { status: 403 as const, error: "Forbidden" };
      const existing = await tx.trainingCredit.findUnique({
        where: { userId_roundId: { userId, roundId: round.id } },
        select: { id: true },
      });
      if (existing) return alreadyCredited;
      const credit = await tx.trainingCredit.create({
        data: {
          userId,
          roundId: round.id,
          reason,
          source: "MANUAL",
          trainedOn,
          name: user.name,
          memberNumber: user.memberNumber,
          clubNumber,
          clubName: club.fields.clubName,
          district: club.fields.district,
          division: club.fields.division,
          area: club.fields.area,
          officerRole,
          createdById: actor.id,
          createdByName: personLabel(actor),
        },
        select: { id: true, roundId: true, clubNumber: true, officerRole: true, reason: true },
      });
      await recordAudit(tx, {
        actor,
        action: AUDIT_ACTIONS.trainingCreditGrant,
        targetUserId: user.id,
        summary: creditSummary({
          user,
          roundName: round.name,
          clubNumber,
          clubName: club.fields.clubName,
          officerRole,
          reason,
          granted: true,
        }),
      });
      return { status: 201 as const, credit };
    })
    .catch((error: unknown) => {
      // P2002: another admin credited them for this round at the same moment.
      if ((error as { code?: unknown } | null)?.code === "P2002") return alreadyCredited;
      throw error;
    });

  if (result.status !== 201) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  log.info("Training credit granted", { userId, roundId: round.id });
  return NextResponse.json(result.credit, { status: 201 });
}
