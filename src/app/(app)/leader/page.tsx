import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { type ClubReportItem, ClubReportList } from "@/components/admin/club-report";
import { OfficialAsOf } from "@/components/admin/official-as-of";
import { LeaderTrainingCard } from "@/components/leader/leader-training-card";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { loadClubTimelines } from "@/lib/club-notes";
import {
  CLUB_REMINDER_INTERVAL_DAYS,
  clubReminderActions,
  loadLastClubReminders,
} from "@/lib/club-reminders";
import { registrationInviteMessage, registrationUrl } from "@/lib/club-sections";
import { markTrainedLastRound, outstandingUserIds } from "@/lib/club-status";
import {
  loadVisitStatuses,
  reportsSentText,
  summarizeVisits,
  visitsNeeded,
} from "@/lib/club-visits";
import { loadLeaderTrainingFor } from "@/lib/leader-roster";
import { areaKey, leaderSummary, loadLeaderView, scopeLabel } from "@/lib/leader-scopes";
import { loadTrainedLastRound } from "@/lib/my-club";
import { daysIntoRound, isRoundEarly, roundAgeText } from "@/lib/round-overview";
import {
  formatRoundDate,
  localDateKey,
  OFFICERS_TRAINED_GOAL,
  roundEndsLabel,
  roundStatus,
} from "@/lib/training-rounds";

export const metadata: Metadata = {
  title: "Leadership | TLI Training",
};

const LEADER_REMINDER_ENDPOINT = "/api/leader/clubs/reminders";
const LEADER_NOTES_ENDPOINT = "/api/leader/clubs/notes";
const LEADER_VISITS_ENDPOINT = "/api/leader/clubs/visits";

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/**
 * The read-only view for Area and Division Directors (LeaderScope, assigned by an admin): officer
 * training for the clubs in their scope only, with each club's reminder and WhatsApp actions.
 * Scopes are read from the database on every request.
 */
export default async function LeaderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");

  const query = await searchParams;
  const view = await loadLeaderView(userId, {
    roundId: first(query.round),
    area: first(query.area),
  });

  if (!view) {
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight">Leadership</h2>
        <Card>
          <CardHeader>
            <CardTitle>This page is for Area and Division Directors</CardTitle>
            <CardDescription>
              If you're an Area or Division Director, ask a district admin to give you leader access
              for your area or division. You'll then see your clubs' officer training here.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard" className="text-sm font-medium text-primary">
              Back to your dashboard
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const title = view.scopes.map(scopeLabel).join(" · ");
  const header = (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-muted-foreground">
        Officer training for your clubs: Distinguished Club Program goal 9 needs at least{" "}
        {OFFICERS_TRAINED_GOAL} of the 7 club officers trained in each round. Clubs you can act on
        now come first.
      </p>
    </div>
  );

  const training = await loadLeaderTrainingFor(userId, view.scopes);
  const trainingCard = <LeaderTrainingCard {...training} />;

  if (!view.round) {
    return (
      <div className="space-y-6">
        {header}
        <p className="text-sm text-muted-foreground">
          The district hasn't set up a training round yet. Check back once it has.
        </p>
        {trainingCard}
      </div>
    );
  }

  const { round, timeZone, rows, visible, areas, areaFilter, official } = view;
  const now = new Date();
  const finished = roundStatus(round, now, timeZone) === "past";
  // A day into a round every club is short of the goal (backlog 9.4, as 8.8 on the admin pages).
  const early =
    roundStatus(round, now, timeZone) === "current" &&
    isRoundEarly(daysIntoRound(round, now, timeZone));
  const clubNumbers = rows.flatMap((row) => (row.clubNumber ? [row.clubNumber] : []));
  const [reminders, origin, isAdmin] = await Promise.all([
    loadLastClubReminders(round.id, clubNumbers),
    getAppOrigin(),
    requireAdmin(session).then(Boolean),
  ]);
  // Club visits count in Toastmasters' visit rounds, not training rounds (backlog 8.3).
  const today = localDateKey(now, timeZone);
  const [timelines, { visitRound, statuses: visitStatuses }, trainedLastRound] = await Promise.all([
    loadClubTimelines(clubNumbers, { id: userId, isAdmin }, timeZone),
    loadVisitStatuses(clubNumbers, round, today),
    // Officers who trained last round but not yet this one say so (backlog 9.4).
    finished ? new Map<string, string>() : loadTrainedLastRound(outstandingUserIds(visible), round),
  ]);
  const shown = markTrainedLastRound(visible, trainedLastRound);
  const items: ClubReportItem[] = shown.map((club) => ({
    club,
    // A finished round shows outcomes, not reminders (backlog 8.2).
    actions:
      club.clubNumber && !finished
        ? clubReminderActions({
            club,
            round,
            last: reminders.get(club.clubNumber) ?? null,
            now,
            timeZone,
            origin,
            endpoint: LEADER_REMINDER_ENDPOINT,
            viewerId: userId,
          })
        : null,
    notes: club.clubNumber
      ? {
          endpoint: LEADER_NOTES_ENDPOINT,
          roundId: round.id,
          entries: timelines.get(club.clubNumber) ?? [],
        }
      : null,
    visit:
      club.clubNumber && visitRound
        ? {
            endpoint: LEADER_VISITS_ENDPOINT,
            roundId: round.id,
            roundName: visitRound.name,
            today,
            status: visitStatuses.get(club.clubNumber) ?? null,
          }
        : null,
  }));
  const clubNumbersOf = (list: typeof rows) =>
    list.flatMap((row) => (row.clubNumber ? [row.clubNumber] : []));
  const visitSummary = visitRound ? summarizeVisits(clubNumbersOf(visible), visitStatuses) : null;
  const areaVisits = new Map(
    areas.map((item) => [
      item.key,
      summarizeVisits(
        clubNumbersOf(rows.filter((row) => areaKey(row) === item.key)),
        visitStatuses,
      ),
    ]),
  );
  const invite = {
    url: registrationUrl(origin),
    message: registrationInviteMessage({
      roundName: round.name,
      roundEndsOn: round.endsOn,
      origin,
    }),
  };

  const summary = leaderSummary(visible);
  const status = roundStatus(round, now, timeZone);
  const showAreas = areas.length > 1 || view.scopes.some((scope) => scope.level !== "AREA");
  const csvParams = new URLSearchParams({
    round: round.id,
    ...(areaFilter ? { area: areaFilter } : {}),
  });
  const tiles = [
    {
      label: `Clubs at ${OFFICERS_TRAINED_GOAL} or more`,
      value: `${summary.clubsMeetingGoal} of ${summary.clubs}`,
      note: `${OFFICERS_TRAINED_GOAL} or more of the 7 club officer roles trained, by TLI's or Toastmasters' count.`,
    },
    {
      label: "Officer roles trained",
      value: String(summary.officersTrained),
      note: "Across these clubs this round, on TLI.",
    },
    {
      label: finished
        ? "Clubs that missed the goal"
        : early
          ? "Below the goal so far"
          : "Clubs needing help",
      value: String(summary.clubsNeedingHelp),
      note: finished
        ? `Fewer than ${OFFICERS_TRAINED_GOAL} roles trained by the end of the round.`
        : early
          ? `${roundAgeText(round.name, daysIntoRound(round, now, timeZone))}: too early to say which clubs need help.`
          : `Fewer than ${OFFICERS_TRAINED_GOAL} roles trained so far.`,
    },
    ...(visitRound && visitSummary
      ? [
          {
            label: "Club visits",
            value: `${visitSummary.visited} of ${visitSummary.clubs}`,
            note: [
              // Distinguished Area is judged per area: across several, count the areas with enough.
              areaVisits.size > 1 && !areaFilter
                ? `${[...areaVisits.values()].filter((area) => area.visited >= area.needed).length} of ${areaVisits.size} areas have enough for Distinguished Area`
                : visitSummary.visited >= visitSummary.needed
                  ? "Enough for Distinguished Area"
                  : `${visitSummary.needed} needed for Distinguished Area`,
              reportsSentText(visitSummary.reported),
              `${visitRound.name} (${visitRound.dates})`,
            ].join(" · "),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      {header}

      <Card>
        <CardHeader>
          <CardTitle>
            {round.name}
            {status === "current" ? "" : status === "past" ? " (finished)" : " (not started)"}
          </CardTitle>
          <CardDescription>
            {status === "current"
              ? roundEndsLabel(round, now, timeZone)
              : `${formatRoundDate(round.startsOn)} to ${formatRoundDate(round.endsOn)}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form method="get" className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <label htmlFor="leader-round" className="text-sm font-medium">
                Round
              </label>
              <select
                id="leader-round"
                name="round"
                defaultValue={round.id}
                className={SELECT_CLASS}
              >
                {view.rounds.map((item) => (
                  <option key={item.id} value={item.id}>
                    {roundStatus(item, now, timeZone) === "current"
                      ? `${item.name} (current)`
                      : item.name}
                  </option>
                ))}
              </select>
            </div>
            {areas.length > 1 ? (
              <div className="space-y-2">
                <label htmlFor="leader-area" className="text-sm font-medium">
                  Area
                </label>
                <select
                  id="leader-area"
                  name="area"
                  defaultValue={areaFilter}
                  className={SELECT_CLASS}
                >
                  <option value="">All my areas</option>
                  {areas.map((item) => (
                    <option key={item.key} value={item.key}>
                      Area {item.key}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="flex flex-col gap-2 md:col-span-3 md:flex-row">
              <button
                type="submit"
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/80"
              >
                Show
              </button>
              <ExternalButtonLink
                href={`/api/leader/clubs?${csvParams.toString()}`}
                variant="outline"
                className="w-full md:w-auto"
              >
                Export CSV
              </ExternalButtonLink>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.label}>
            <CardHeader>
              <CardDescription>{tile.label}</CardDescription>
              <CardTitle className="text-3xl tabular-nums">{tile.value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{tile.note}</CardContent>
          </Card>
        ))}
      </div>

      {showAreas && areas.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h3>By area</h3>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <caption className="sr-only">
                Clubs, clubs at the goal and clubs visited in each area
              </caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Area</TableHead>
                  <TableHead scope="col">Clubs</TableHead>
                  <TableHead scope="col">At {OFFICERS_TRAINED_GOAL}+</TableHead>
                  {visitRound ? <TableHead scope="col">Visited</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {areas.map((item) => {
                  const params = new URLSearchParams({ round: round.id, area: item.key });
                  return (
                    <TableRow key={item.key}>
                      <TableHead scope="row" className="font-normal">
                        <Link
                          href={`/leader?${params.toString()}`}
                          className="font-medium text-primary"
                          aria-current={areaFilter === item.key ? "true" : undefined}
                        >
                          Area {item.key}
                        </Link>
                      </TableHead>
                      <TableCell className="tabular-nums">{item.clubs}</TableCell>
                      <TableCell className="tabular-nums">{item.clubsMeetingGoal}</TableCell>
                      {visitRound ? (
                        <TableCell className="tabular-nums">
                          {(() => {
                            const visited = areaVisits.get(item.key);
                            if (!visited) return "–";
                            return `${visited.visited} of ${visited.clubs}${
                              visited.visited >= visited.needed ? "" : ` (${visited.needed} needed)`
                            }`;
                          })()}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {trainingCard}

      {official.state === "unavailable" ? (
        <p role="status" className="rounded-lg border border-dashed p-3 text-sm">
          The official Toastmasters club list is unavailable right now, so only clubs with
          registered officers or completions are listed and Toastmasters' own counts are missing.
          Try again later.
        </p>
      ) : null}

      <OfficialAsOf asOf={official.asOf} timeZone={timeZone} now={now} />

      <ClubReportList
        finished={finished}
        items={items}
        invite={invite}
        official={{ audience: "leader", timeZone, now }}
      />

      <details className="rounded-lg border p-4 text-sm [&_li]:leading-relaxed">
        <summary className="cursor-pointer font-medium">How clubs are counted</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            A role is trained when someone in that role at the club finished officer training on TLI
            during the round. "Trained (in person)" means a TLI admin credited them with training
            done in person, at a TLI event for example; it counts the same.
          </li>
          <li>
            "In progress" means someone with that club and role on their profile has started;
            "Registered, not started" that they're on TLI but haven't started; "Not registered" that
            nobody with that role at the club is on TLI yet.
          </li>
          <li>
            "Toastmasters says" is the club's officers-trained count in the official Toastmasters
            reports, with the date of the report. It counts training anywhere and lags by a day or
            more; a line under the count says why the two differ.
          </li>
          <li>
            Goal 9 goes by the higher of the two counts: Toastmasters' records decide the goal and
            include training anywhere, while TLI's can be ahead of a report that lags. "Meets goal
            by Toastmasters' count" means theirs is the higher. Once a round has ended, each club
            shows whether it met the goal.
          </li>
          <li>
            "Remind outstanding officers" emails the club's registered officers who haven't
            finished, at most once every {CLUB_REMINDER_INTERVAL_DAYS} days per club. You see who it
            goes to and the message before it's sent, in your name. The WhatsApp message uses first
            names only.
          </li>
          <li>
            Club visits count in Toastmasters' two visit rounds: 1 July to 30 November and 1
            December to 31 May. Distinguished Area needs Club Visit Reports for at least 75% of the
            area's clubs in each ({visitsNeeded(5)} of 5 clubs, {visitsNeeded(6)} of 6). "Record a
            visit" on a club keeps the day and whether the report went to Toastmasters; send the
            report itself on Toastmasters' site.
          </li>
          <li>
            Notes on a club are seen by admins and the club's Area and Division Directors, never by
            the club's officers. Use them so you don't both message the same officers.
          </li>
        </ul>
      </details>
    </div>
  );
}
