import Link from "next/link";
import { redirect } from "next/navigation";

import {
  ClubReportFilters,
  type ClubReportItem,
  ClubReportList,
  ClubReportSummary,
  OfficialListNotice,
} from "@/components/admin/club-report";
import { OfficialAsOf } from "@/components/admin/official-as-of";
import { ButtonLink, ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  loadClubStatusReport,
  markTrainedLastRound,
  outstandingUserIds,
  summarizeClubStatus,
} from "@/lib/club-status";
import { loadTrainedLastRound } from "@/lib/my-club";
import { daysIntoRound, isRoundEarly, roundAgeText } from "@/lib/round-overview";
import { dateKey, filterClubs, filterOptions, roundStatus } from "@/lib/training-rounds";

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function AdminClubsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireAdmin(await auth());
  if (!admin) redirect("/dashboard");

  const query = await searchParams;
  const { rounds, round, rows, official, timeZone } = await loadClubStatusReport(
    first(query.round) || null,
  );

  const header = (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">Clubs</h2>
      <p className="mt-1 text-muted-foreground">
        Who to chase for Distinguished Club Program goal 9: at least four of the seven club officers
        trained in each round. Clubs you can act on now come first.
      </p>
    </div>
  );

  if (!round) {
    return (
      <div className="space-y-6">
        {header}
        <p className="text-sm text-muted-foreground">
          No training rounds yet. <Link href="/admin/rounds">Add a training round</Link> with the
          district's dates to see which clubs have trained their officers.
        </p>
      </div>
    );
  }

  const filters = {
    round: round.id,
    district: first(query.district),
    division: first(query.division),
    area: first(query.area),
  };
  const visible = filterClubs(rows, filters);
  const reconciliationParams = new URLSearchParams(
    Object.entries(filters).filter(([, value]) => value),
  );
  const now = new Date();
  const finished = roundStatus(round, now, timeZone) === "past";
  const clubNumbers = visible.flatMap((club) => (club.clubNumber ? [club.clubNumber] : []));
  const [reminders, origin, timelines, trainedLastRound] = await Promise.all([
    loadLastClubReminders(round.id, clubNumbers),
    getAppOrigin(),
    loadClubTimelines(clubNumbers, { id: admin.id, isAdmin: true }, timeZone),
    // Officers who trained last round but not yet this one say so (backlog 9.4).
    finished ? new Map<string, string>() : loadTrainedLastRound(outstandingUserIds(visible), round),
  ]);
  const items: ClubReportItem[] = markTrainedLastRound(visible, trainedLastRound).map((club) => ({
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
            viewerId: admin.id,
          })
        : null,
    notes: club.clubNumber
      ? {
          endpoint: "/api/admin/clubs/notes",
          roundId: round.id,
          entries: timelines.get(club.clubNumber) ?? [],
        }
      : null,
  }));
  const invite = {
    url: registrationUrl(origin),
    message: registrationInviteMessage({
      roundName: round.name,
      roundEndsOn: round.endsOn,
      origin,
    }),
  };
  const roundOptions = rounds.map((item) => {
    const status = roundStatus(item, now, timeZone);
    return {
      id: item.id,
      name: item.name,
      label: status === "current" ? `${item.name} (current)` : item.name,
    };
  });

  return (
    <div className="space-y-6">
      {header}
      <details className="rounded-lg border p-4 text-sm [&_li]:leading-relaxed">
        <summary className="cursor-pointer font-medium">How clubs are counted</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            Only completions of courses marked "Counts towards officer training" count, and only
            when they fall within the round's dates ({dateKey(round.startsOn)} to{" "}
            {dateKey(round.endsOn)}, {timeZone} time).
          </li>
          <li>
            The club, role, district, division and area are what the learner had on their profile
            when they completed the course.
          </li>
          <li>
            A role is trained when at least one person in it completed officer training this round.
            Each person counts under the roles they had at their latest completion. Someone holding
            two offices (a Secretary who is also Treasurer) counts for both, as Toastmasters counts
            training per office. An in-person credit counts for the one role recorded on it.
          </li>
          <li>
            District roles (Area Director and up), "Other" and missing roles are listed but don't
            count towards the club's four.
          </li>
          <li>
            For roles not trained yet: "In progress" means someone with that club and role on their
            profile now has started an officer-training course; "Registered, not started" means
            they're on TLI but haven't started; "Not registered" means nobody with that role at the
            club is on TLI.
          </li>
          <li>
            "Toastmasters says" is the club's officers-trained count in the official Toastmasters
            reports for the matching training period, with the date of the report it comes from. It
            can differ: it counts training anywhere, and it lags by a day or more. A line under the
            count says why: trained on TLI after Toastmasters' last update (it should catch up), not
            yet reported to Toastmasters (submit them from the reconciliation list), or trained
            elsewhere (credit them on TLI).
          </li>
          <li>
            Goal 9 goes by the higher of the two counts: Toastmasters' records decide the goal and
            include training anywhere, while TLI's can be ahead of a report that lags. "Meets goal
            by Toastmasters' count" means theirs is the higher. Once a round has ended, each club
            shows whether it met the goal.
          </li>
          <li>
            "Trained (in person)" means an admin credited the officer with training done outside
            TLI's courses, such as at a TLI event, under Users or{" "}
            <Link href="/admin/clubs/attendance">from an attendance list</Link>. A credit counts
            exactly like finishing an officer-training course in the round, for the club and role
            recorded on it, and credited officers aren't reminded.
          </li>
          <li>
            "Remind outstanding officers" emails the club's registered officers who haven't
            finished, except anyone who turned reminder emails off, at most once every{" "}
            {CLUB_REMINDER_INTERVAL_DAYS} days per club. It shows who it goes to and the message
            before sending, and it's sent in your name. The WhatsApp message uses first names only.
          </li>
          <li>
            Notes on a club are seen by admins and the club's Area and Division Directors, never by
            the club's officers. Reminders sent show in the same history.
          </li>
        </ul>
      </details>
      <ClubReportFilters rounds={roundOptions} filters={filters} options={filterOptions(rows)} />
      <Card>
        <CardHeader>
          <CardTitle>Compare with Toastmasters</CardTitle>
          <CardDescription>
            For this round and these filters: per club, TLI's officers trained online and in person
            against Toastmasters' count, with the difference; or every trained officer with their
            member number, to submit to Toastmasters.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 md:flex-row">
          <ExternalButtonLink
            href={`/api/admin/clubs/reconciliation?${reconciliationParams.toString()}`}
            variant="outline"
            className="w-full md:w-auto"
          >
            Reconciliation CSV
          </ExternalButtonLink>
          <ExternalButtonLink
            href={`/api/admin/clubs/reconciliation?${reconciliationParams.toString()}&view=people`}
            variant="outline"
            className="w-full md:w-auto"
          >
            Trained officers CSV
          </ExternalButtonLink>
          <ButtonLink href="/admin/clubs/attendance" variant="outline" className="w-full md:w-auto">
            Credit an attendance list
          </ButtonLink>
        </CardContent>
      </Card>
      <ClubReportSummary
        {...summarizeClubStatus(visible)}
        earlyNote={
          roundStatus(round, now, timeZone) === "current" &&
          isRoundEarly(daysIntoRound(round, now, timeZone))
            ? roundAgeText(round.name, daysIntoRound(round, now, timeZone))
            : null
        }
      />
      <OfficialListNotice official={official} />
      <OfficialAsOf asOf={official.asOf} timeZone={timeZone} now={now} />
      <ClubReportList
        finished={finished}
        items={items}
        invite={invite}
        official={{
          audience: "admin",
          timeZone,
          now,
          links: {
            not_reported: {
              href: `/api/admin/clubs/reconciliation?${reconciliationParams.toString()}`,
              label: "Reconciliation CSV",
            },
            trained_elsewhere: {
              href: "/admin/clubs/attendance",
              label: "Credit an attendance list",
            },
          },
        }}
      />
    </div>
  );
}
