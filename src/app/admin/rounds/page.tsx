import Link from "next/link";
import { redirect } from "next/navigation";

import { RoundsAdmin } from "@/components/admin/rounds-admin";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { dateKey, getTimeZone, listRounds, roundStatus } from "@/lib/training-rounds";

export default async function AdminRoundsPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const timeZone = getTimeZone();
  const now = new Date();
  const rounds = (await listRounds()).map((round) => ({
    id: round.id,
    name: round.name,
    startsOn: dateKey(round.startsOn),
    endsOn: dateKey(round.endsOn),
    status: roundStatus(round, now, timeZone),
  }));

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
