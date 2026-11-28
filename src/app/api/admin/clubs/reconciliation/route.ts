import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { loadClubStatusReport } from "@/lib/club-status";
import { csvFilename } from "@/lib/csv";
import { reconciliationCsv, reconciliationPeopleCsv } from "@/lib/reconciliation";
import { filterClubs } from "@/lib/training-rounds";

/**
 * GET /api/admin/clubs/reconciliation: CSV comparing TLI's officer-training counts with
 * Toastmasters' official ones for a round (src/lib/reconciliation.ts), one row per club. With
 * `view=people`, one row per trained club officer instead, to submit to Toastmasters. Filters:
 * round, district, division, area, as on the Clubs report.
 */
export async function GET(request: Request) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const { round, rows: allRows, timeZone } = await loadClubStatusReport(searchParams.get("round"));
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

  const people = searchParams.get("view") === "people";
  const body = people
    ? reconciliationPeopleCsv(rows, round.name, timeZone)
    : reconciliationCsv(rows, round.name, { timeZone });
  const filename = csvFilename(
    people ? "tli-trained-officers" : "tli-reconciliation",
    round.name,
    searchParams.get("district") ? `district-${searchParams.get("district")}` : "",
  );
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
