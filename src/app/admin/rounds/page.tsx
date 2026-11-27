import Link from "next/link";
import { redirect } from "next/navigation";

import { RoundsAdmin } from "@/components/admin/rounds-admin";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { loadLatestSnapshotInfo } from "@/lib/round-snapshots";
import { dateKey, getTimeZone, listRounds, roundStatus } from "@/lib/training-rounds";

function formatSavedAt(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

export default async function AdminRoundsPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const timeZone = getTimeZone();
  const now = new Date();
  const stored = await listRounds();
  const snapshots = await loadLatestSnapshotInfo(stored.map((round) => round.id));
  const rounds = stored.map((round) => {
    const snapshot = snapshots.get(round.id);
    return {
      id: round.id,
      name: round.name,
      startsOn: dateKey(round.startsOn),
      endsOn: dateKey(round.endsOn),
      status: roundStatus(round, now, timeZone),
      latestResult: snapshot
        ? `Result saved ${formatSavedAt(snapshot.createdAt, timeZone)} by ${snapshot.takenByName}`
        : null,
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Training rounds</h2>
        <p className="mt-1 text-muted-foreground">
          The periods in which club officers must be trained for the Distinguished Club Program.
        </p>
      </div>
      <details className="rounded-lg border p-4 text-sm [&_li]:leading-relaxed">
        <summary className="cursor-pointer font-medium">What a training round is for</summary>
        <div className="mt-3 space-y-3 text-muted-foreground">
          <p>
            Distinguished Club Program goal 9 asks each club to have at least four of its seven club
            officers trained in each of the year's two training periods. Add each period here with
            the dates your district uses; confirm them with the district before you start.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Only courses marked{" "}
              <span className="font-medium text-foreground">Counts towards officer training</span>{" "}
              in their settings count. A completion counts for the round whose dates it falls in,
              first and last day included (dates in the {timeZone} time zone).
            </li>
            <li>
              The <Link href="/admin/clubs">Clubs</Link> report shows, per round, which officer
              roles each club has trained.
            </li>
            <li>
              While a round is running, learners who finished an officer-training course in an
              earlier round can start it again so it counts for this round. Their earlier completion
              stays on record.
            </li>
            <li>
              When a round ends, use{" "}
              <span className="font-medium text-foreground">Save round result</span> to freeze its
              result as it stands, so later profile or course changes don't alter it. The one-page
              summary (for printing or a PDF) and its CSV use the latest saved result; you can save
              again to replace it.
            </li>
            <li>
              Rounds can't overlap. Deleting a round removes only its dates; no completions are
              deleted.
            </li>
          </ul>
        </div>
      </details>
      <RoundsAdmin rounds={rounds} />
    </div>
  );
}
