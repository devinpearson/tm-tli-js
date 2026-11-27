import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { CLUB_REMINDER_STATUS, sendClubReminder } from "@/lib/club-reminders";
import {
  distinctScopes,
  findClubRow,
  loadLeaderScopes,
  loadScopedClubStatus,
} from "@/lib/leader-scopes";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const log = logger.child({ route: "/api/leader/clubs/reminders", method: "POST" });

const bodySchema = z.object({
  clubNumber: z.string().trim().min(1).max(20),
  roundId: z.string().trim().min(1).max(100),
});

/**
 * An Area or Division Director reminds one of their own clubs' outstanding officers (the same
 * service as the admin Clubs report, src/lib/club-reminders.ts). The caller's scopes are read
 * from the database, and whether the club is inside one is decided from the club's own district,
 * division and area (the reports API's listing, else TLI's records), never from the request.
 * A club outside every scope gets the same 404 as one that doesn't exist.
 */
export async function POST(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const scopes = distinctScopes(await loadLeaderScopes(userId));
  if (scopes.length === 0) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Send a club number and a round." }, { status: 400 });
  }

  const round = await prisma.trainingRound.findUnique({ where: { id: parsed.data.roundId } });
  if (!round) return NextResponse.json({ error: "That round no longer exists." }, { status: 404 });

  try {
    const { rows } = await loadScopedClubStatus(scopes, round);
    const club = findClubRow(rows, parsed.data.clubNumber);
    if (!club?.clubNumber) {
      log.info("Leader reminder refused: club not in scope", {
        userId,
        clubNumber: parsed.data.clubNumber,
      });
      return NextResponse.json({ error: "That club isn't one of yours." }, { status: 404 });
    }

    const result = await sendClubReminder({
      clubNumber: club.clubNumber,
      round,
      sender: { id: userId },
      origin: await getAppOrigin(),
    });
    if (!result.ok) {
      const { reason, ...rest } = result;
      return NextResponse.json({ reason, ...rest }, { status: CLUB_REMINDER_STATUS[reason] });
    }
    log.info("Leader club reminder sent", {
      clubNumber: club.clubNumber,
      sent: result.sent,
      failed: result.failed,
      optedOut: result.optedOut,
    });
    return NextResponse.json(result);
  } catch (error) {
    log.error("Leader club reminder failed", { clubNumber: parsed.data.clubNumber, error });
    return NextResponse.json({ error: "Unable to send the reminder." }, { status: 500 });
  }
}
