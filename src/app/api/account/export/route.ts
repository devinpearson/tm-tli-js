import { NextResponse } from "next/server";

import { loadAccountExport } from "@/lib/account-data";
import { auth } from "@/lib/auth";
import { exportFilename } from "@/lib/legal";
import { logger } from "@/lib/logger";
import { createRateLimiter } from "@/lib/rate-limit";

// A download reads every row the person has; a few an hour is plenty for a person and keeps a
// script from hammering the database. In memory: see src/lib/rate-limit.ts.
const exportLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000 });

/**
 * "Download my data" on the profile page: everything stored about the signed-in person, as a
 * JSON file (src/lib/account-data.ts).
 */
export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rateLimit = exportLimiter.check(userId);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "You've downloaded your data several times recently. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const now = new Date();
  const body = await loadAccountExport(userId, now);
  if (!body) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  logger.info("Data export downloaded", { route: "/api/account/export", userId });
  return new NextResponse(`${JSON.stringify(body, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFilename(now)}"`,
      "Cache-Control": "no-store",
    },
  });
}
