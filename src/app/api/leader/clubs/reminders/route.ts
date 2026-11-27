import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { CLUB_REMINDER_STATUS, previewClubReminder, sendClubReminder } from "@/lib/club-reminders";
import { loadLeaderClub, loadLeaderScopes } from "@/lib/leader-scopes";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import type { RoundDates } from "@/lib/training-rounds";

const log = logger.child({ route: "/api/leader/clubs/reminders" });

const bodySchema = z.object({
  clubNumber: z.string().trim().min(1).max(20),
  roundId: z.string().trim().min(1).max(100),
});

type Checked =
  | { ok: false; response: NextResponse }
  | { ok: true; userId: string; clubNumber: string; round: RoundDates };

/**
 * The checks GET and POST share: signed in, a leader scope, a valid club and round, and the club
 * inside one of the caller's scopes (decided from the club's own district, division and area: the
 * reports API's listing, else TLI's records, never the request). A club outside every scope gets
 * the same 404 as one that doesn't exist.
 */
async function check(input: unknown): Promise<Checked> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if ((await loadLeaderScopes(userId)).length === 0) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Send a club number and a round." }, { status: 400 }),
    };
  }
  const round = await prisma.trainingRound.findUnique({ where: { id: parsed.data.roundId } });
  if (!round) {
    return {
      ok: false,
      response: NextResponse.json({ error: "That round no longer exists." }, { status: 404 }),
    };
  }
  const found = await loadLeaderClub(userId, parsed.data.clubNumber, round);
  if (found.state !== "ok") {
    log.info("Leader reminder refused: club not in scope", {
      userId,
      clubNumber: parsed.data.clubNumber,
    });
    return {
      ok: false,
      response: NextResponse.json({ error: "That club isn't one of yours." }, { status: 404 }),
    };
  }
  return { ok: true, userId, clubNumber: found.club.clubNumber, round };
}

/**
 * The reminder's preview for one of the leader's clubs: names and roles of who it goes to and
 * who's skipped (no email addresses), and each email's subject and text as POST would send them.
 * `?clubNumber=…&roundId=…`.
 */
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
    log.error("Leader club reminder preview failed", { clubNumber: checked.clubNumber, error });
    return NextResponse.json({ error: "Unable to prepare the reminder." }, { status: 500 });
  }
}

/**
 * An Area or Division Director reminds one of their own clubs' outstanding officers (the same
 * service as the admin Clubs report, src/lib/club-reminders.ts).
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
    log.info("Leader club reminder sent", {
      clubNumber: checked.clubNumber,
      sent: result.sent,
      failed: result.failed,
      optedOut: result.optedOut,
    });
    return NextResponse.json(result);
  } catch (error) {
    log.error("Leader club reminder failed", { clubNumber: checked.clubNumber, error });
    return NextResponse.json({ error: "Unable to send the reminder." }, { status: 500 });
  }
}
