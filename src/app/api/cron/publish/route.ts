import { NextResponse } from "next/server";

import { logger } from "@/lib/logger";
import { checkCronAuthorization } from "@/lib/reminders";
import { runScheduledPublishing } from "@/lib/scheduled-publishing";

export const dynamic = "force-dynamic";

const log = logger.child({ route: "/api/cron/publish", method: "POST" });

/**
 * Applies the courses' scheduled publish and unpublish dates that are due
 * (src/lib/scheduled-publishing.ts). Called hourly by the server's cron with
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
    log.warn("Scheduled publishing refused: bad or missing secret");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const started = Date.now();
    const result = await runScheduledPublishing();
    if (result.blocked.length > 0) {
      log.warn("Scheduled publishing skipped courses without lessons", {
        courseIds: result.blocked,
      });
    }
    log.info("Scheduled publishing finished", {
      published: result.published,
      unpublished: result.unpublished,
      cleared: result.cleared,
      blocked: result.blocked.length,
      durationMs: Date.now() - started,
    });
    return NextResponse.json(result);
  } catch (error) {
    log.error("Scheduled publishing failed", { error });
    return NextResponse.json({ error: "Scheduled publishing failed" }, { status: 500 });
  }
}
