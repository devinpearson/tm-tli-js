import Link from "next/link";
import { redirect } from "next/navigation";

import { CopyText } from "@/components/admin/copy-text";
import { LeaderReminderButton } from "@/components/admin/leader-reminder-button";
import { Badge } from "@/components/ui/badge";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { registrationUrl } from "@/lib/club-sections";
import {
  LEADER_REMINDER_INTERVAL_DAYS,
  loadLeaderReminderState,
  needsLeaderReminder,
  planLeaderReminders,
} from "@/lib/leader-reminders";
import {
  holdersLabel,
  loadLeaderRoster,
  ROSTER_KIND_LABELS,
  ROSTER_STATUS_LABELS,
  type RosterStatus,
} from "@/lib/leader-roster";
import {
  LEADER_TRACK_STATUS_LABELS,
  loadLeaderTrack,
  outstandingCourses,
} from "@/lib/leader-track";
import { placeLabel } from "@/lib/user-admin";

const STATUS_VARIANT: Record<RosterStatus, "default" | "secondary" | "outline" | "destructive"> = {
  trained: "default",
  in_progress: "secondary",
  not_started: "outline",
  no_courses: "outline",
  not_on_tli: "destructive",
};

/**
 * District leaders' own training (backlog 6.9, 7.7): Area and Division Directors and the district
 * trio, whether they've finished the courses targeted at their roles, against the 85% target. The
 * target is measured against the expected roster (every area and division the reports API lists),
 * so leaders who never registered count; without the API it falls back to leaders on TLI.
 */
export default async function AdminLeadersPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const { rows, summary, courses } = await loadLeaderTrack();
  const [roster, reminderState, origin] = await Promise.all([
    loadLeaderRoster(rows, courses),
    loadLeaderReminderState(rows.filter(needsLeaderReminder).map((row) => row.userId)),
    getAppOrigin(),
  ]);
  const reminderPlan = planLeaderReminders({ rows, ...reminderState });
  const rosterSummary = roster.state === "ok" ? roster.summary : null;
  const notOnTli =
    roster.state === "ok"
      ? roster.positions.filter((position) => position.status === "not_on_tli")
      : [];
  // "5 Division Directors, 24 Area Directors"
  const notOnTliByKind = (["DISTRICT", "DIVISION", "AREA"] as const)
    .map((kind) => {
      const count = notOnTli.filter((position) => position.kind === kind).length;
      return count > 0 ? `${count} ${ROSTER_KIND_LABELS[kind]}` : "";
    })
    .filter(Boolean)
    .join(", ");

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">District leaders</h2>
        <p className="mt-1 text-muted-foreground">
          Area and Division Directors' and other district leaders' own training, against the
          district's target of {summary.target}% trained.
        </p>
      </div>

      <details className="rounded-lg border p-4 text-sm [&_li]:leading-relaxed">
        <summary className="cursor-pointer font-medium">Who is counted, and how</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            District leaders are people whose officer role (main or additional) is Area Director,
            Division Director, District Director, Program Quality Director or Club Growth Director,
            and anyone with leader access (an Area scope counts as Area Director, a Division scope
            as Division Director).
          </li>
          <li>
            A leader is trained once they've finished every published course targeted at each of
            their leader roles (the course's "For" roles). Courses for everyone don't count here.
          </li>
          <li>
            Someone with District leader access but no district role on their profile is measured
            against the courses for the District Director, Program Quality Director and Club Growth
            Director.
          </li>
          <li>
            The percentage is of positions: one Area Director for every area and one Division
            Director for every division in Toastmasters' reports, plus the District Director,
            Program Quality Director and Club Growth Director. A position nobody on TLI holds counts
            as not trained. Someone holds a position through leader access for it, or else through
            the role on their profile and their club's area or division.
          </li>
          <li>
            "Remind leaders who haven't finished" emails each leader on TLI who hasn't finished,
            with the courses still to do, at most once every {LEADER_REMINDER_INTERVAL_DAYS} days
            each. Leaders with reminder emails off are skipped.
          </li>
          <li>
            Positions and leaders whose roles have no targeted course yet are listed but left out of
            the percentage. Target a course at the role under{" "}
            <Link href="/admin/courses" className="text-primary">
              Courses
            </Link>
            .
          </li>
        </ul>
      </details>

      <Card>
        <CardHeader>
          <CardTitle>
            <h3>
              {rosterSummary && rosterSummary.percent !== null
                ? `${rosterSummary.percent}% of leader positions trained (${rosterSummary.trained} of ${rosterSummary.counted})`
                : summary.percent === null
                  ? "No leaders to count yet"
                  : `${summary.percent}% trained (${summary.trained} of ${summary.counted} on TLI)`}
            </h3>
          </CardTitle>
          <CardDescription>
            {rosterSummary && rosterSummary.percent !== null ? (
              <>
                {rosterSummary.meetsTarget
                  ? `Target of ${rosterSummary.target}% reached.`
                  : `${rosterSummary.needed} more to train for ${rosterSummary.target}%.`}{" "}
                Counted against every area and division Toastmasters lists for District{" "}
                {roster.state === "ok" ? roster.districts.join(", ") : ""}
                {rosterSummary.notOnTli > 0
                  ? `; ${rosterSummary.notOnTli} of the positions have nobody on TLI yet.`
                  : "."}
              </>
            ) : (
              <>
                {summary.counted === 0
                  ? courses.length === 0
                    ? "No published course is targeted at a district leader role yet."
                    : "Nobody holds a district leader role with a targeted course yet."
                  : summary.meetsTarget
                    ? `Target of ${summary.target}% reached among leaders on TLI.`
                    : `${summary.needed} more to train for ${summary.target}% of leaders on TLI.`}
                {summary.uncounted > 0
                  ? ` ${summary.uncounted} listed without a course for their role.`
                  : ""}
                {roster.state === "unavailable"
                  ? " Toastmasters' reports couldn't be reached, so leaders who aren't on TLI aren't counted."
                  : ""}
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {rosterSummary ? (
            <ul className="grid gap-2 sm:grid-cols-3">
              {rosterSummary.byKind.map((item) => (
                <li key={item.kind} className="rounded-lg border p-3 text-sm">
                  <p className="font-medium">{ROSTER_KIND_LABELS[item.kind]}</p>
                  <p className="text-muted-foreground">
                    {item.counted === 0
                      ? `${item.positions} ${item.positions === 1 ? "position" : "positions"}, no course yet`
                      : `${item.trained} of ${item.counted} trained${item.notOnTli > 0 ? ` · ${item.notOnTli} not on TLI` : ""}`}
                  </p>
                </li>
              ))}
            </ul>
          ) : summary.byRole.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {summary.byRole.map((role) => (
                <li key={role.role} className="rounded-lg border p-3 text-sm">
                  <p className="font-medium">{role.role}</p>
                  <p className="text-muted-foreground">
                    {role.percent === null
                      ? `${role.leaders} ${role.leaders === 1 ? "leader" : "leaders"}, no course yet`
                      : `${role.trained} of ${role.leaders} trained (${role.percent}%) · ${role.courses} ${role.courses === 1 ? "course" : "courses"}`}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
          <LeaderReminderButton
            recipients={reminderPlan.recipients.length}
            recentlyReminded={reminderPlan.recentlyReminded.length}
            optedOut={reminderPlan.optedOut.length}
            intervalDays={LEADER_REMINDER_INTERVAL_DAYS}
          />
          <ExternalButtonLink
            href="/api/admin/leaders?format=csv"
            variant="outline"
            className="w-full md:w-auto"
          >
            Export CSV
          </ExternalButtonLink>
        </CardContent>
      </Card>

      {roster.state === "ok" && roster.positions.length > 0 ? (
        <section className="space-y-3" aria-labelledby="roster-heading">
          <div>
            <h3 id="roster-heading" className="text-lg font-semibold">
              Positions
            </h3>
            <p className="text-sm text-muted-foreground">
              Who holds each position on TLI: whoever has leader access for it, else someone whose
              profile names the role in that place.
            </p>
          </div>
          {notOnTli.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-dashed p-3 text-sm">
              <p>
                {notOnTli.length} {notOnTli.length === 1 ? "position has" : "positions have"} nobody
                on TLI ({notOnTliByKind}). Send them the registration link; once registered, give
                them leader access from their page under Users.
              </p>
              <CopyText
                items={[
                  {
                    label: "Copy registration link",
                    text: registrationUrl(origin),
                    copied: "Registration link copied.",
                  },
                ]}
              />
            </div>
          ) : null}
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              All {roster.positions.length} positions
            </summary>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2" aria-label="Leader positions">
              {roster.positions.map((position) => (
                <li
                  key={position.key}
                  className="flex items-start justify-between gap-2 rounded-lg border p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{position.label}</p>
                    <p className="text-muted-foreground break-words">
                      {position.holders.length === 0
                        ? position.status === "not_on_tli"
                          ? null
                          : holdersLabel(position)
                        : position.holders.map((holder, index) => (
                            <span key={holder.userId}>
                              {index > 0 ? ", " : null}
                              <Link
                                href={`/admin/users/${encodeURIComponent(holder.userId)}`}
                                className="text-primary"
                              >
                                {holder.name}
                              </Link>
                              {holder.via === "profile" ? " (from their profile)" : null}
                            </span>
                          ))}
                    </p>
                  </div>
                  <Badge variant={STATUS_VARIANT[position.status]} className="shrink-0">
                    {ROSTER_STATUS_LABELS[position.status]}
                  </Badge>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}

      <h3 className="text-lg font-semibold">Leaders on TLI</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nobody has a district leader role or leader access yet. Set roles under{" "}
          <Link href="/admin/users" className="text-primary">
            Users
          </Link>
          .
        </p>
      ) : (
        <ul className="space-y-2" aria-label="District leaders">
          {rows.map((row) => {
            const left = outstandingCourses(row);
            return (
              <li key={row.userId} className="space-y-1 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/admin/users/${encodeURIComponent(row.userId)}`}
                    className="font-medium text-primary"
                  >
                    {row.name}
                  </Link>
                  <Badge variant={STATUS_VARIANT[row.status]}>
                    {LEADER_TRACK_STATUS_LABELS[row.status]}
                  </Badge>
                </div>
                <p className="text-muted-foreground">
                  {row.roles
                    .map((role) => `${role.role}: ${LEADER_TRACK_STATUS_LABELS[role.status]}`)
                    .join(" · ")}
                </p>
                {placeLabel(row) || row.scopeLabels.length > 0 ? (
                  <p className="text-xs text-muted-foreground break-words">
                    {[placeLabel(row), ...row.scopeLabels].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {row.coursesTotal > 0 ? (
                  <p className="text-xs text-muted-foreground break-words">
                    {row.coursesDone} of {row.coursesTotal} courses done
                    {left.length > 0 ? ` · still to finish: ${left.join(", ")}` : ""}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
