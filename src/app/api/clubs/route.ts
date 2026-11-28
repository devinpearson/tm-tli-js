import { NextResponse } from "next/server";
import { z } from "zod";

import { getClientIp } from "@/lib/client-ip";
import {
  CLUB_QUERY_MAX_LENGTH,
  CLUB_QUERY_MIN_LENGTH,
  ClubLookupUnavailableError,
  isClubNumberQuery,
  searchClubs,
} from "@/lib/clubs";
import { loadHomeDistricts } from "@/lib/home-districts";
import { logger } from "@/lib/logger";
import { createRateLimiter } from "@/lib/rate-limit";

// Public (the register page uses it before there is a session), so limited per client IP. The
// picker debounces typing and src/lib/clubs.ts caches answers, so 60 a minute leaves room for a
// training room sharing one venue network while still capping what one caller can send upstream.
// In memory: see src/lib/rate-limit.ts.
const CLUB_SEARCH_PER_IP = { limit: 60, windowMs: 60 * 1000 };
const clubSearchLimiter = createRateLimiter(CLUB_SEARCH_PER_IP);
const log = logger.child({ route: "/api/clubs", method: "GET" });

const querySchema = z
  .string({ error: "Enter a club name or number." })
  .trim()
  .max(CLUB_QUERY_MAX_LENGTH, `Enter at most ${CLUB_QUERY_MAX_LENGTH} characters.`)
  // Names need two characters; a number may be one digit (club 1 exists).
  .refine((q) => q.length >= CLUB_QUERY_MIN_LENGTH || isClubNumberQuery(q), {
    error: `Enter at least ${CLUB_QUERY_MIN_LENGTH} characters.`,
  });

export async function GET(request: Request) {
  const rateLimit = clubSearchLimiter.check(getClientIp(request.headers));
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many club searches. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const query = querySchema.safeParse(new URL(request.url).searchParams.get("q") ?? undefined);
  if (!query.success) {
    return NextResponse.json(
      { error: query.error.issues[0]?.message ?? "Invalid search" },
      { status: 400 },
    );
  }

  try {
    // The districts TLI serves come first (backlog 9.1).
    const clubs = await searchClubs(query.data, { homeDistricts: await loadHomeDistricts() });
    return NextResponse.json({ clubs }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (error) {
    if (error instanceof ClubLookupUnavailableError) {
      log.warn("Club search unavailable", { error });
      return NextResponse.json(
        { error: "Club search is unavailable right now." },
        { status: 503, headers: { "Retry-After": "30" } },
      );
    }
    log.error("Club search failed", { error });
    return NextResponse.json({ error: "Club search failed." }, { status: 500 });
  }
}
