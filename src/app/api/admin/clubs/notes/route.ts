import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  addClubNote,
  clubNoteDeleteSchema,
  clubNoteInputSchema,
  deleteClubNote,
  findClubNote,
  knownClubName,
  loadClubTimelines,
} from "@/lib/club-notes";
import { canonicalClubNumber } from "@/lib/clubs";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getTimeZone } from "@/lib/training-rounds";

const log = logger.child({ route: "/api/admin/clubs/notes" });

const querySchema = z.object({ clubNumber: z.string().trim().min(1).max(20) });

function badClub() {
  return NextResponse.json({ error: "That isn't a club number." }, { status: 400 });
}

/** A club's follow-up history (notes and reminders, every round), newest first. `?clubNumber=…`. */
export async function GET(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = querySchema.safeParse({
    clubNumber: new URL(request.url).searchParams.get("clubNumber") ?? undefined,
  });
  const clubNumber = parsed.success ? canonicalClubNumber(parsed.data.clubNumber) : null;
  if (!clubNumber) return badClub();

  const timelines = await loadClubTimelines(
    [clubNumber],
    { id: admin.id, isAdmin: true },
    getTimeZone(),
  );
  return NextResponse.json({ clubNumber, entries: timelines.get(clubNumber) ?? [] });
}

/** Adds a note on any club (admins). Body: { clubNumber, body, roundId? }. */
export async function POST(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = clubNoteInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues.find((issue) => issue.path[0] === "body")?.message;
    return NextResponse.json(
      { error: message ?? "Send a club number and a note." },
      { status: 400 },
    );
  }
  const clubNumber = canonicalClubNumber(parsed.data.clubNumber);
  if (!clubNumber) return badClub();
  const round = parsed.data.roundId
    ? await prisma.trainingRound.findUnique({
        where: { id: parsed.data.roundId },
        select: { id: true },
      })
    : null;

  try {
    const note = await addClubNote({
      club: { clubNumber, clubName: await knownClubName(clubNumber) },
      roundId: round?.id ?? null,
      body: parsed.data.body,
      author: admin,
    });
    if (!note) return NextResponse.json({ error: "Your account wasn't found." }, { status: 403 });
    log.info("Club note added", { clubNumber, noteId: note.id });
    return NextResponse.json({ ok: true, id: note.id }, { status: 201 });
  } catch (error) {
    log.error("Adding a club note failed", { clubNumber, error });
    return NextResponse.json({ error: "Unable to save the note." }, { status: 500 });
  }
}

/** Deletes any club's note (admins). Body: { id }. */
export async function DELETE(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = clubNoteDeleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Send the note." }, { status: 400 });
  const note = await findClubNote(parsed.data.id);
  if (!note) return NextResponse.json({ error: "That note no longer exists." }, { status: 404 });

  try {
    const deleted = await deleteClubNote({
      note,
      clubName: await knownClubName(note.clubNumber),
      actor: admin,
    });
    if (!deleted) {
      return NextResponse.json({ error: "That note no longer exists." }, { status: 404 });
    }
    log.info("Club note deleted", { clubNumber: note.clubNumber, noteId: note.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    log.error("Deleting a club note failed", { noteId: note.id, error });
    return NextResponse.json({ error: "Unable to delete the note." }, { status: 500 });
  }
}
