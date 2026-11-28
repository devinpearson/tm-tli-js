import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { CLUB_REMINDER_STATUS, previewClubReminder, sendClubReminder } from "@/lib/club-reminders";
import { canonicalClubNumber } from "@/lib/clubs";
import { logger } from "@/lib/logger";
import { canRemindOwnClub, clubAccess } from "@/lib/my-club";
import { prisma } from "@/lib/prisma";
import type { RoundDates } from "@/lib/training-rounds";

const log = logger.child({ route: "/api/club/reminders" });

const bodySchema = z.object({
  clubNumber: z.string().trim().min(1).max(20),
  roundId: z.string().trim().min(1).max(100),
});

type Checked =
  | { ok: false; response: NextResponse }
  | { ok: true; userId: string; clubNumber: string; round: RoundDates };

/**
 * The checks GET and POST share (backlog 8.4): signed in, the President or VP Education of a club
 * on their profile (read from the database), and the request's club being that club. Any other
 * club gets a 404, as if it didn't exist.
 */
async function check(input: unknown): Promise<Checked> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { clubNumber: true, officerRole: true, additionalOfficerRoles: true },
  });
  if (!canRemindOwnClub(user)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Only your club's President or VP Education can send reminders." },
        { status: 403 },
      ),
    };
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Send a club number and a round." }, { status: 400 }),
    };
  }
  const access = clubAccess(user);
  if (!access.allowed || canonicalClubNumber(parsed.data.clubNumber) !== access.clubNumber) {
    log.info("Own-club reminder refused: not their club", { userId });
    return {
      ok: false,
      response: NextResponse.json({ error: "That isn't your club." }, { status: 404 }),
    };
  }
  const round = await prisma.trainingRound.findUnique({ where: { id: parsed.data.roundId } });
  if (!round) {
    return {
      ok: false,
      response: NextResponse.json({ error: "That round no longer exists." }, { status: 404 }),
    };
  }
  return { ok: true, userId, clubNumber: access.clubNumber, round };
}

/** The reminder's preview for the officer's own club, as POST would send it. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const checked = await check({
    clubNumber: params.get("clubNumber") ?? undefined,
    roundId: params.get("roundId") ?? undefined,
  });
  if (!checked.ok) return checked.response;
  try {
    const result = await previewClubReminder({
      clubNumber: checked.clubNumber,
      round: checked.round,
      sender: { id: checked.userId },
      origin: await getAppOrigin(),
    });
    if (!result.ok) {
      const { reason, ...rest } = result;
      return NextResponse.json({ reason, ...rest }, { status: CLUB_REMINDER_STATUS[reason] });
    }
    return NextResponse.json(result);
  } catch (error) {
    log.error("Own-club reminder preview failed", { clubNumber: checked.clubNumber, error });
    return NextResponse.json({ error: "Unable to prepare the reminder." }, { status: 500 });
  }
}

/**
 * A club's President or VP Education reminds their own club's outstanding officers: the same
 * service, email and per-club limit as leaders and admins (src/lib/club-reminders.ts).
 */
export async function POST(request: Request) {
  const checked = await check(await request.json().catch(() => null));
  if (!checked.ok) return checked.response;
  try {
    const result = await sendClubReminder({
      clubNumber: checked.clubNumber,
      round: checked.round,
      sender: { id: checked.userId },
      origin: await getAppOrigin(),
    });
    if (!result.ok) {
      const { reason, ...rest } = result;
      return NextResponse.json({ reason, ...rest }, { status: CLUB_REMINDER_STATUS[reason] });
    }
    log.info("Own-club reminder sent", {
      clubNumber: checked.clubNumber,
      sent: result.sent,
      failed: result.failed,
      optedOut: result.optedOut,
    });
    return NextResponse.json(result);
  } catch (error) {
    log.error("Own-club reminder failed", { clubNumber: checked.clubNumber, error });
    return NextResponse.json({ error: "Unable to send the reminder." }, { status: 500 });
  }
}
