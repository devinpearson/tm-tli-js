import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { clubStatusCsv } from "@/lib/club-status";
import { CSV_BOM, CSV_LINE_END, csvFilename } from "@/lib/csv";
import { loadLeaderView } from "@/lib/leader-scopes";

/**
 * GET /api/leader/clubs: the leader view's clubs as CSV, for the caller's own scopes only
 * (LeaderScope, read from the database). Filters: round, area (e.g. "D01"). Member numbers are
 * left out. 403 for anyone without leader access.
 */
export async function GET(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const view = await loadLeaderView(userId, {
    roundId: searchParams.get("round"),
    area: searchParams.get("area"),
  });
  if (!view) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!view.round) {
    return NextResponse.json({ error: "No training rounds yet." }, { status: 404 });
  }

  const filename = csvFilename(
    view.areaFilter ? `tli-clubs-area-${view.areaFilter}` : "tli-clubs",
    view.round.name,
  );
  const csv = clubStatusCsv(view.visible, view.round.name, { memberNumbers: false });
  return new NextResponse(`${CSV_BOM}${csv}${CSV_LINE_END}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
