import { NextResponse } from "next/server";

import { resolveAppOrigin } from "@/lib/certificates";
import { checkCronAuthorization, sendDueReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

/**
 * Sends one batch of reminder emails (src/lib/reminders.ts). Called by the server's cron with
 * `Authorization: Bearer <CRON_SECRET>` (deploy/README.md); public in the proxy, so it checks the
 * secret itself. 503 while CRON_SECRET is unset.
 */
export async function POST(request: Request) {
  const access = checkCronAuthorization(
    request.headers.get("authorization"),
    process.env.CRON_SECRET,
  );
  if (access === "disabled") {
    return NextResponse.json({ error: "Scheduled jobs are disabled" }, { status: 503 });
  }
  if (access === "unauthorized") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Links in the emails use the public URL (AUTH_URL), not the 127.0.0.1 address cron calls.
    const origin = resolveAppOrigin(process.env.AUTH_URL, null, null);
    const result = await sendDueReminders({ origin });
    console.log(`[TLI] Reminder run: ${JSON.stringify(result)}`);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[TLI] Reminder run failed:", error);
    return NextResponse.json({ error: "Reminder run failed" }, { status: 500 });
  }
}
