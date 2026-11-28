/**
 * The checks the leader routes for one club share (notes, visits): signed in with a leader scope,
 * and the club inside one of their scopes. Scopes are read from the database, never the session.
 */

import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { loadLeaderClub, loadLeaderScopes, pickLeaderRound } from "@/lib/leader-scopes";

export type LeaderCaller = { ok: true; userId: string } | { ok: false; response: NextResponse };

/** Signed in with a leader scope: 401 when signed out, 403 without a scope. */
export async function leaderCaller(): Promise<LeaderCaller> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if ((await loadLeaderScopes(userId)).length === 0) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ok: true, userId };
}

/**
 * The club when it's inside one of the caller's scopes, judged by its place in `roundId`'s rows
 * (else the default round's): the reports API's listing, else TLI's records, never the request.
 * Null for a club outside every scope, which gets the same 404 as one that doesn't exist.
 */
export async function leaderClubInScope(
  userId: string,
  clubNumber: string,
  roundId?: string | null,
) {
  const { round } = await pickLeaderRound(roundId);
  if (!round) return null;
  const found = await loadLeaderClub(userId, clubNumber, round);
  return found.state === "ok" ? { club: found.club, round } : null;
}

export function notYourClub() {
  return NextResponse.json({ error: "That club isn't one of yours." }, { status: 404 });
}
