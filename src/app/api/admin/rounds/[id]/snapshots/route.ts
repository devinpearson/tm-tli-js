import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { csvFilename } from "@/lib/csv";
import { loadLatestSnapshot, roundSnapshotCsv, saveRoundSnapshot } from "@/lib/round-snapshots";

/**
 * POST /api/admin/rounds/[id]/snapshots: "Save round result". Freezes the round's Clubs report
 * as a RoundSnapshot (src/lib/round-snapshots.ts), audited. Saving again adds another snapshot;
 * the latest is the one shown. Answers its id, time, author and headline numbers (201).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  try {
    const result = await saveRoundSnapshot(id, admin.id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ...result.snapshot, summary: result.summary }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to save the round result" }, { status: 500 });
  }
}

/**
 * GET /api/admin/rounds/[id]/snapshots: the latest saved result's rows as CSV, one row per club
 * with each officer role's status and names (admin-only). 404 until a result has been saved.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const latest = await loadLatestSnapshot(id);
  if (!latest) {
    return NextResponse.json(
      { error: "No result saved for this round yet. Use Save round result first." },
      { status: 404 },
    );
  }
  const filename = csvFilename("tli-round-result", latest.data.round.name);
  return new NextResponse(roundSnapshotCsv(latest.data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
