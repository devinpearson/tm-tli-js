import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { loadClubTimelines } from "@/lib/club-notes";
import { clubStatusCsv, markTrainedLastRound, outstandingUserIds } from "@/lib/club-status";
import { loadVisitStatuses } from "@/lib/club-visits";
import { areaSummaryCsv, buildAreaSummary, latestFollowUps } from "@/lib/council-summary";
import { CSV_BOM, CSV_LINE_END, csvFilename } from "@/lib/csv";
import { loadLeaderTrainingFor } from "@/lib/leader-roster";
import { loadLeaderView } from "@/lib/leader-scopes";
import { loadTrainedLastRound } from "@/lib/my-club";
import { localDateKey, roundStatus } from "@/lib/training-rounds";

/**
 * GET /api/leader/clubs: the leader view's clubs as CSV, for the caller's own scopes only
 * (LeaderScope, read from the database). Filters: round, area (e.g. "D01"). Member numbers are
 * left out; areas read "C01"; the last two columns are each club's visit in the visit round the
 * page shows. `view=areas` gives the "By area" council summary instead. 403 for anyone without
 * leader access.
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
  const now = new Date();
  if (searchParams.get("view") === "areas") return areasCsv(userId, view, now);
  const finished = roundStatus(view.round, now, view.timeZone) === "past";
  const clubNumbers = view.visible.flatMap((row) => (row.clubNumber ? [row.clubNumber] : []));
  // The visit round the page shows, with each club's visit in it (backlog 9.5), and who trained
  // last round (9.4).
  const [{ statuses }, trainedLastRound] = await Promise.all([
    loadVisitStatuses(clubNumbers, view.round, localDateKey(now, view.timeZone)),
    finished
      ? new Map<string, string>()
      : loadTrainedLastRound(outstandingUserIds(view.visible), view.round),
  ]);
  const csv = clubStatusCsv(markTrainedLastRound(view.visible, trainedLastRound), view.round.name, {
    memberNumbers: false,
    finished,
    visits: statuses,
  });
  return new NextResponse(`${CSV_BOM}${csv}${CSV_LINE_END}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

type LeaderView = NonNullable<Awaited<ReturnType<typeof loadLeaderView>>> & {
  round: NonNullable<Awaited<ReturnType<typeof loadLeaderView>>>["round"] & object;
};

/**
 * `view=areas`: the "By area" council summary as CSV (backlog 9.3), every area in the caller's
 * scopes, whatever the area filter.
 */
async function areasCsv(userId: string, view: LeaderView, now: Date) {
  const { round, rows, areas, timeZone, scopes } = view;
  const clubNumbers = rows.flatMap((row) => (row.clubNumber ? [row.clubNumber] : []));
  const isAdmin = Boolean(await requireAdmin(await auth()));
  const [training, timelines, { visitRound, statuses }] = await Promise.all([
    loadLeaderTrainingFor(userId, scopes),
    loadClubTimelines(clubNumbers, { id: userId, isAdmin }, timeZone),
    loadVisitStatuses(clubNumbers, round, localDateKey(now, timeZone)),
  ]);
  const summary = buildAreaSummary({
    areaKeys: areas.map((item) => item.key),
    rows,
    visits: statuses,
    areaDirectors: training.areaDirectors?.state === "ok" ? training.areaDirectors.positions : null,
    followUps: latestFollowUps(timelines),
  });
  const csv = areaSummaryCsv(summary, {
    roundName: round.name,
    visitRoundName: visitRound?.name ?? null,
    timeZone,
  });
  return new NextResponse(`${CSV_BOM}${csv}${CSV_LINE_END}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFilename("tli-areas", round.name)}"`,
    },
  });
}
