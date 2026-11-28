import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  addClubVisit,
  type ClubVisitRow,
  canChangeClubVisit,
  clubVisitDeleteSchema,
  clubVisitInputSchema,
  clubVisitUpdateSchema,
  deleteClubVisit,
  findClubVisit,
  setClubVisitReported,
  visitDateProblem,
} from "@/lib/club-visits";
import { leaderCaller, leaderClubInScope, notYourClub } from "@/lib/leader-club-access";
import { logger } from "@/lib/logger";
import { getTimeZone, localDateKey, parseDateKey } from "@/lib/training-rounds";

const log = logger.child({ route: "/api/leader/clubs/visits" });

function gone() {
  return NextResponse.json({ error: "That visit no longer exists." }, { status: 404 });
}

/**
 * Records a visit to one of the leader's clubs (backlog 8.3).
 * Body: { clubNumber, visitedOn: "YYYY-MM-DD", reportSent?, note?, roundId? }.
 */
export async function POST(request: Request) {
  const caller = await leaderCaller();
  if (!caller.ok) return caller.response;
  const parsed = clubVisitInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues.find((issue) => issue.path[0] === "note")?.message;
    return NextResponse.json(
      { error: message ?? "Send a club number and the day of the visit." },
      { status: 400 },
    );
  }
  const today = localDateKey(new Date(), getTimeZone());
  const problem = visitDateProblem(parsed.data.visitedOn, today);
  const visitedOn = parseDateKey(parsed.data.visitedOn);
  if (problem || !visitedOn) {
    return NextResponse.json({ error: problem ?? "Choose the day of the visit." }, { status: 400 });
  }

  const found = await leaderClubInScope(caller.userId, parsed.data.clubNumber, parsed.data.roundId);
  if (!found) {
    log.info("Club visit refused: club not in scope", {
      userId: caller.userId,
      clubNumber: parsed.data.clubNumber,
    });
    return notYourClub();
  }
  try {
    const visit = await addClubVisit({
      club: found.club,
      visitedOn,
      reportSent: parsed.data.reportSent,
      note: parsed.data.note ?? null,
      author: { id: caller.userId },
    });
    if (!visit) return NextResponse.json({ error: "Your account wasn't found." }, { status: 403 });
    log.info("Club visit recorded", { clubNumber: found.club.clubNumber, visitId: visit.id });
    return NextResponse.json({ ok: true, id: visit.id }, { status: 201 });
  } catch (error) {
    log.error("Recording a club visit failed", { clubNumber: found.club.clubNumber, error });
    return NextResponse.json({ error: "Unable to save the visit." }, { status: 500 });
  }
}

type Changeable =
  | { ok: true; visit: ClubVisitRow; clubName: string | null }
  | { ok: false; response: NextResponse };

/** The visit and the caller's right to change it: the author or an admin, club in scope. */
async function changeableVisit(
  userId: string,
  id: string,
  roundId?: string | null,
): Promise<Changeable> {
  const visit = await findClubVisit(id);
  if (!visit) return { ok: false, response: gone() };
  const found = await leaderClubInScope(userId, visit.clubNumber, roundId);
  if (!found) return { ok: false, response: gone() };
  const isAdmin = Boolean(await requireAdmin(await auth()));
  if (!canChangeClubVisit(visit, { id: userId, isAdmin })) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Only the leader who recorded the visit, or an admin, can change it." },
        { status: 403 },
      ),
    };
  }
  return { ok: true, visit, clubName: found.club.clubName ?? null };
}

/** Marks whether the visit's report went to Toastmasters. Body: { id, reportSent, roundId? }. */
export async function PATCH(request: Request) {
  const caller = await leaderCaller();
  if (!caller.ok) return caller.response;
  const parsed = clubVisitUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Send the visit." }, { status: 400 });

  const checked = await changeableVisit(caller.userId, parsed.data.id, parsed.data.roundId);
  if (!checked.ok) return checked.response;
  try {
    const updated = await setClubVisitReported({
      visit: checked.visit,
      reportSent: parsed.data.reportSent,
      clubName: checked.clubName,
      actor: { id: caller.userId },
    });
    if (!updated) return gone();
    log.info("Club visit updated", { visitId: checked.visit.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    log.error("Updating a club visit failed", { visitId: checked.visit.id, error });
    return NextResponse.json({ error: "Unable to update the visit." }, { status: 500 });
  }
}

/** Deletes a visit. Body: { id, roundId? }. */
export async function DELETE(request: Request) {
  const caller = await leaderCaller();
  if (!caller.ok) return caller.response;
  const parsed = clubVisitDeleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Send the visit." }, { status: 400 });

  const checked = await changeableVisit(caller.userId, parsed.data.id, parsed.data.roundId);
  if (!checked.ok) return checked.response;
  try {
    const deleted = await deleteClubVisit({
      visit: checked.visit,
      clubName: checked.clubName,
      actor: { id: caller.userId },
    });
    if (!deleted) return gone();
    log.info("Club visit deleted", { visitId: checked.visit.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    log.error("Deleting a club visit failed", { visitId: checked.visit.id, error });
    return NextResponse.json({ error: "Unable to delete the visit." }, { status: 500 });
  }
}
