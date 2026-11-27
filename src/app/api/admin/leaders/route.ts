import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { csvFilename } from "@/lib/csv";
import { leaderTrackCsv, loadLeaderTrack } from "@/lib/leader-track";

/**
 * The district-leader track (src/lib/leader-track.ts) as JSON, or as CSV with `format=csv`:
 * every district leader, whether they've finished the courses for their roles, and the rollup
 * against the 85% target.
 */
export async function GET(request: Request) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { rows, summary, courses } = await loadLeaderTrack();
  if (new URL(request.url).searchParams.get("format") === "csv") {
    const filename = csvFilename("tli-district-leaders", new Date().toISOString().slice(0, 10));
    return new NextResponse(leaderTrackCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  return NextResponse.json({
    summary,
    courses: courses.map(({ id, title, targetRoles }) => ({ id, title, targetRoles })),
    leaders: rows,
  });
}
