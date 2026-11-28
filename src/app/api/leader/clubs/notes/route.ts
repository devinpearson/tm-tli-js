import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  addClubNote,
  canDeleteClubNote,
  clubNoteDeleteSchema,
  clubNoteInputSchema,
  deleteClubNote,
  findClubNote,
  loadClubTimelines,
} from "@/lib/club-notes";
import {
  leaderClubInScope as clubInScope,
  leaderCaller,
  notYourClub as notYours,
} from "@/lib/leader-club-access";
import { logger } from "@/lib/logger";
import { getTimeZone } from "@/lib/training-rounds";

const log = logger.child({ route: "/api/leader/clubs/notes" });

const querySchema = z.object({
  clubNumber: z.string().trim().min(1).max(20),
  roundId: z.string().trim().min(1).max(100).nullish(),
});

/** One of the leader's clubs' follow-up history, newest first. `?clubNumber=…&roundId=…`. */
export async function GET(request: Request) {
  const caller = await leaderCaller();
  if (!caller.ok) return caller.response;
  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({
    clubNumber: params.get("clubNumber") ?? undefined,
    roundId: params.get("roundId"),
  });
  if (!parsed.success) return NextResponse.json({ error: "Send a club number." }, { status: 400 });

  const found = await clubInScope(caller.userId, parsed.data.clubNumber, parsed.data.roundId);
  if (!found) return notYours();
  const isAdmin = Boolean(await requireAdmin(await auth()));
  const timelines = await loadClubTimelines(
    [found.club.clubNumber],
    { id: caller.userId, isAdmin },
    getTimeZone(),
  );
  return NextResponse.json({
    clubNumber: found.club.clubNumber,
    entries: timelines.get(found.club.clubNumber) ?? [],
  });
}

/** Adds a note on one of the leader's clubs. Body: { clubNumber, body, roundId? }. */
export async function POST(request: Request) {
  const caller = await leaderCaller();
  if (!caller.ok) return caller.response;
  const parsed = clubNoteInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues.find((issue) => issue.path[0] === "body")?.message;
    return NextResponse.json(
      { error: message ?? "Send a club number and a note." },
      { status: 400 },
    );
  }

  const found = await clubInScope(caller.userId, parsed.data.clubNumber, parsed.data.roundId);
  if (!found) {
    log.info("Leader note refused: club not in scope", {
      userId: caller.userId,
      clubNumber: parsed.data.clubNumber,
    });
    return notYours();
  }
  try {
    const note = await addClubNote({
      club: found.club,
      roundId: found.round.id,
      body: parsed.data.body,
      author: { id: caller.userId },
    });
    if (!note) return NextResponse.json({ error: "Your account wasn't found." }, { status: 403 });
    log.info("Leader club note added", { clubNumber: found.club.clubNumber, noteId: note.id });
    return NextResponse.json({ ok: true, id: note.id }, { status: 201 });
  } catch (error) {
    log.error("Adding a leader club note failed", { clubNumber: found.club.clubNumber, error });
    return NextResponse.json({ error: "Unable to save the note." }, { status: 500 });
  }
}

/**
 * Deletes a note on one of the leader's clubs: their own, or any when they're also an admin.
 * Body: { id, roundId? }.
 */
export async function DELETE(request: Request) {
  const caller = await leaderCaller();
  if (!caller.ok) return caller.response;
  const parsed = clubNoteDeleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Send the note." }, { status: 400 });

  const note = await findClubNote(parsed.data.id);
  if (!note) return NextResponse.json({ error: "That note no longer exists." }, { status: 404 });
  const found = await clubInScope(caller.userId, note.clubNumber, parsed.data.roundId);
  if (!found) return NextResponse.json({ error: "That note no longer exists." }, { status: 404 });
  const isAdmin = Boolean(await requireAdmin(await auth()));
  if (!canDeleteClubNote(note, { id: caller.userId, isAdmin })) {
    return NextResponse.json(
      { error: "Only the note's author or an admin can delete it." },
      { status: 403 },
    );
  }

  try {
    const deleted = await deleteClubNote({
      note,
      clubName: found.club.clubName,
      actor: { id: caller.userId },
    });
    if (!deleted) {
      return NextResponse.json({ error: "That note no longer exists." }, { status: 404 });
    }
    log.info("Leader club note deleted", { clubNumber: note.clubNumber, noteId: note.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    log.error("Deleting a leader club note failed", { noteId: note.id, error });
    return NextResponse.json({ error: "Unable to delete the note." }, { status: 500 });
  }
}
