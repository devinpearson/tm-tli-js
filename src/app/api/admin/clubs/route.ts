import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { clubReportCsv, filterClubs, loadClubReport, summarizeClubs } from "@/lib/training-rounds";

/** The Clubs report as JSON, or as CSV with `format=csv`. Filters: round, district, division, area. */
export async function GET(request: Request) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const { round, clubs } = await loadClubReport(searchParams.get("round"));
  if (!round) {
    return NextResponse.json(
      { error: "No training rounds yet. Add one under Training rounds." },
      { status: 404 },
    );
  }

  const rows = filterClubs(clubs, {
    district: searchParams.get("district") ?? undefined,
    division: searchParams.get("division") ?? undefined,
    area: searchParams.get("area") ?? undefined,
  });

  if (searchParams.get("format") === "csv") {
    const filename = `tli-clubs-${round.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "round"}.csv`;
    // A byte order mark so Excel reads the names as UTF-8.
    return new NextResponse(`﻿${clubReportCsv(rows, round.name)}\r\n`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  return NextResponse.json({
    round: { id: round.id, name: round.name, startsOn: round.startsOn, endsOn: round.endsOn },
    summary: summarizeClubs(rows),
    clubs: rows,
  });
}
