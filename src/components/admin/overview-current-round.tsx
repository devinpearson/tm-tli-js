import Link from "next/link";

import { OfficialAsOf } from "@/components/admin/official-as-of";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { areaLabel } from "@/lib/club-sections";
import {
  clubsReportHref,
  isRoundEarly,
  loadRoundOverview,
  roundAgeText,
} from "@/lib/round-overview";
import {
  CLUB_OFFICER_ROLES,
  formatRoundDate,
  NO_CLUB_LABEL,
  OFFICERS_TRAINED_GOAL,
} from "@/lib/training-rounds";
import { cn } from "@/lib/utils";

const GOAL = `${OFFICERS_TRAINED_GOAL} of ${CLUB_OFFICER_ROLES.length}`;

function plural(count: number, word: string) {
  return `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;
}

function Bone({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)}
    />
  );
}

/** Shown while the current round's numbers load (they may wait on the reports API). */
export function OverviewCurrentRoundSkeleton() {
  return (
    <Card role="status" aria-live="polite">
      <span className="sr-only">Loading the current round…</span>
      <CardHeader>
        <Bone className="h-5 w-40" />
        <Bone className="h-4 w-64 max-w-full" />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <div key={key} className="space-y-2 rounded-lg border p-3">
              <Bone className="h-4 w-24" />
              <Bone className="h-7 w-16" />
            </div>
          ))}
        </div>
        {[0, 1, 2].map((key) => (
          <Bone key={key} className="h-4 w-full" />
        ))}
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

/**
 * The admin overview's "Current round" section: clubs at four of seven, clubs at risk, roles
 * trained and the clubs closest to the goal (the quick wins). Render it inside <Suspense> so the rest of the
 * overview doesn't wait for the Toastmasters reports API.
 */
export async function OverviewCurrentRound() {
  const overview = await loadRoundOverview();

  if (overview.state === "no_round") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>Current round</h3>
          </CardTitle>
          <CardDescription>No round is open.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {overview.upcoming ? (
            <p>
              Next: <span className="font-medium">{overview.upcoming.name}</span>, from{" "}
              {formatRoundDate(overview.upcoming.startsOn)} to{" "}
              {formatRoundDate(overview.upcoming.endsOn)}.
            </p>
          ) : (
            <p className="text-muted-foreground">No round is planned either.</p>
          )}
          <ButtonLink href="/admin/rounds" variant="outline" className="w-full sm:w-auto">
            {overview.upcoming ? "Manage training rounds" : "Create a training round"}
          </ButtonLink>
        </CardContent>
      </Card>
    );
  }

  const { round, daysLeft, endingSoon, daysIn, summary, official, timeZone } = overview;
  // A day into a round every club is short of the goal; don't call them at risk yet (8.8).
  const early = isRoundEarly(daysIn);
  const ofClubs =
    summary.clubScope === "all"
      ? `of ${plural(summary.clubs, "club")}`
      : `of ${plural(summary.clubs, "club")} on TLI`;
  const daysLabel = daysLeft <= 1 ? "Last day today" : `${daysLeft} days left`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Current round: {round.name}</h3>
        </CardTitle>
        <CardDescription>
          Ends {formatRoundDate(round.endsOn)} · {daysLabel}
        </CardDescription>
        {endingSoon ? (
          <p role="status" className="rounded-lg border border-dashed p-3 text-sm font-medium">
            Ending soon: {daysLeft <= 1 ? "today is the last day" : `only ${daysLeft} days left`}.
            Chase the clubs below now.
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat
            label={`Clubs at ${GOAL}`}
            value={summary.clubsMeetingGoal.toLocaleString("en")}
            note={ofClubs}
          />
          <Stat
            label={early ? "Below the goal so far" : "Clubs at risk"}
            value={summary.clubsAtRisk.toLocaleString("en")}
            note={
              early
                ? `${roundAgeText(round.name, daysIn)}: too early to call clubs at risk`
                : `0–${OFFICERS_TRAINED_GOAL - 1} roles trained; ${summary.clubsWithNoneTrained} with none`
            }
          />
          <div className="col-span-2 md:col-span-1">
            <Stat
              label="Officer roles trained"
              value={summary.rolesTrained.total.toLocaleString("en")}
              note={`${summary.rolesTrained.online} online, ${summary.rolesTrained.inPerson} in person only`}
            />
          </div>
        </div>

        {summary.clubScope === "all" ? (
          <OfficialAsOf asOf={official.asOf} timeZone={timeZone} what="club list and counts" />
        ) : null}

        {summary.clubScope === "tli" && summary.clubs > 0 ? (
          <p className="text-xs text-muted-foreground">
            The Toastmasters club list couldn't be fetched, so clubs with nobody on TLI aren't
            counted.
          </p>
        ) : null}

        {summary.closestToGoal.length > 0 ? (
          <div className="space-y-2">
            <h4 className="text-sm font-medium">Closest to the goal</h4>
            <p className="text-xs text-muted-foreground">
              The quick wins: clubs a role or two short, with someone on TLI, first.
            </p>
            <ul className="divide-y rounded-lg border text-sm">
              {summary.closestToGoal.map((club) => {
                const area = areaLabel(club);
                return (
                  <li key={club.clubNumber} className="flex items-center justify-between gap-3 p-3">
                    <Link
                      href={clubsReportHref(club, round.id)}
                      className="min-w-0 truncate underline-offset-4 hover:underline"
                    >
                      {club.clubName ?? `Club #${club.clubNumber ?? NO_CLUB_LABEL}`}
                      {area ? <span className="text-muted-foreground"> · {area}</span> : null}
                    </Link>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {club.goalCount}/{CLUB_OFFICER_ROLES.length}
                      {club.goalSource === "toastmasters" ? " (Toastmasters)" : ""}, needs{" "}
                      {club.needed}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : summary.clubs > 0 ? (
          <p className="text-sm">Every club has at least {GOAL} officer roles trained.</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            No clubs yet: nobody registered has a club officer role and no officer training was
            completed this round.
          </p>
        )}

        <ButtonLink
          href={`/admin/clubs?round=${encodeURIComponent(round.id)}`}
          variant="outline"
          className="w-full sm:w-auto"
        >
          Full Clubs report
        </ButtonLink>
      </CardContent>
    </Card>
  );
}
