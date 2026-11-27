import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { CLUB_REMINDER_STATUS, previewClubReminder, sendClubReminder } from "@/lib/club-reminders";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const log = logger.child({ route: "/api/admin/clubs/reminders" });

const bodySchema = z.object({
  clubNumber: z.string().trim().min(1).max(20),
  roundId: z.string().trim().min(1).max(100),
});

/**
 * The reminder's preview: who it goes to (names and roles), who's skipped, and the subject and
 * text of each email, exactly as POST would send them now (each officer's unsubscribe link
 * aside). `?clubNumber=…&roundId=…`. Refuses the same way POST would, rate limit included.
 */
export async function GET(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const params = new URL(request.url).searchParams;
  const parsed = bodySchema.safeParse({
    clubNumber: params.get("clubNumber") ?? undefined,
    roundId: params.get("roundId") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Send a club number and a round." }, { status: 400 });
  }
  const round = await prisma.trainingRound.findUnique({ where: { id: parsed.data.roundId } });
  if (!round) return NextResponse.json({ error: "That round no longer exists." }, { status: 404 });

  try {
    const result = await previewClubReminder({
      clubNumber: parsed.data.clubNumber,
      round,
      sender: admin,
      origin: await getAppOrigin(),
    });
    if (!result.ok) {
      const { reason, ...rest } = result;
      return NextResponse.json({ reason, ...rest }, { status: CLUB_REMINDER_STATUS[reason] });
    }
    return NextResponse.json(result);
  } catch (error) {
    log.error("Club reminder preview failed", { clubNumber: parsed.data.clubNumber, error });
    return NextResponse.json({ error: "Unable to prepare the reminder." }, { status: 500 });
  }
}

/**
 * Emails a club's officers who haven't finished officer training this round
 * (src/lib/club-reminders.ts). Admins may remind any club; the service itself doesn't decide who
 * may, so leader views can reuse it with their own check.
 */
export async function POST(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Send a club number and a round." }, { status: 400 });
  }

  const round = await prisma.trainingRound.findUnique({ where: { id: parsed.data.roundId } });
  if (!round) return NextResponse.json({ error: "That round no longer exists." }, { status: 404 });

  try {
    const result = await sendClubReminder({
      clubNumber: parsed.data.clubNumber,
      round,
      sender: admin,
      origin: await getAppOrigin(),
    });
    if (!result.ok) {
      const { reason, ...rest } = result;
      return NextResponse.json({ reason, ...rest }, { status: CLUB_REMINDER_STATUS[reason] });
    }
    log.info("Club reminder sent", {
      clubNumber: parsed.data.clubNumber,
      sent: result.sent,
      failed: result.failed,
      optedOut: result.optedOut,
    });
    return NextResponse.json(result);
  } catch (error) {
    log.error("Club reminder failed", { clubNumber: parsed.data.clubNumber, error });
    return NextResponse.json({ error: "Unable to send the reminder." }, { status: 500 });
  }
}
