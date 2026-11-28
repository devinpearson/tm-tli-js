import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { type LeaderReminderResult, sendLeaderReminders } from "@/lib/leader-reminders";
import { logger } from "@/lib/logger";

const log = logger.child({ route: "/api/admin/leaders/reminders" });

const STATUS: Record<Extract<LeaderReminderResult, { ok: false }>["reason"], number> = {
  sender_missing: 403,
  no_recipients: 409,
  send_failed: 502,
};

/**
 * Emails every district leader on TLI who hasn't finished the courses for their leader roles
 * (src/lib/leader-reminders.ts), skipping anyone reminded in the last few days. Admins only.
 */
export async function POST() {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const result = await sendLeaderReminders({ sender: admin, origin: await getAppOrigin() });
    if (!result.ok) {
      const { reason, ...rest } = result;
      return NextResponse.json({ reason, ...rest }, { status: STATUS[reason] });
    }
    log.info("Leader reminders sent", {
      sent: result.sent,
      failed: result.failed,
      recentlyReminded: result.recentlyReminded,
      optedOut: result.optedOut,
    });
    return NextResponse.json(result);
  } catch (error) {
    log.error("Leader reminders failed", { error });
    return NextResponse.json({ error: "Unable to send the reminders." }, { status: 500 });
  }
}
