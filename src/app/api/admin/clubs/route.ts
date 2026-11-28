import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { clubStatusCsv, loadClubStatusReport, summarizeClubStatus } from "@/lib/club-status";
import { CSV_BOM, CSV_LINE_END, csvFilename } from "@/lib/csv";
import { filterClubs, getTimeZone, roundStatus } from "@/lib/training-rounds";

/**
 * The Clubs report as JSON, or as CSV with `format=csv`: every club with a status per officer
 * role, at-risk clubs first. Filters: round, district, division, area.
 */
export async function GET(request: Request) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const { round, rows: allRows, official } = await loadClubStatusReport(searchParams.get("round"));
  if (!round) {
    return NextResponse.json(
      { error: "No training rounds yet. Add one under Training rounds." },
      { status: 404 },
    );
  }

  const rows = filterClubs(allRows, {
    district: searchParams.get("district") ?? undefined,
    division: searchParams.get("division") ?? undefined,
    area: searchParams.get("area") ?? undefined,
  });

  if (searchParams.get("format") === "csv") {
    const filename = csvFilename("tli-clubs", round.name);
    return new NextResponse(
      `${CSV_BOM}${clubStatusCsv(rows, round.name, {
        finished: roundStatus(round, new Date(), getTimeZone()) === "past",
      })}${CSV_LINE_END}`,
      {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
        },
      },
    );
  }

  return NextResponse.json({
    round: { id: round.id, name: round.name, startsOn: round.startsOn, endsOn: round.endsOn },
    summary: summarizeClubStatus(rows),
    official,
    clubs: rows,
  });
}
