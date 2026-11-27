import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  LEADER_TRACK_STATUS_LABELS,
  type LeaderTrackStatus,
  loadLeaderTrack,
  outstandingCourses,
} from "@/lib/leader-track";
import { placeLabel } from "@/lib/user-admin";

const STATUS_VARIANT: Record<LeaderTrackStatus, "default" | "secondary" | "outline"> = {
  trained: "default",
  in_progress: "secondary",
  not_started: "outline",
  no_courses: "outline",
};

/**
 * District leaders' own training (backlog 6.9): Area and Division Directors and the district trio,
 * whether they've finished the courses targeted at their roles, against the 85% target.
 */
export default async function AdminLeadersPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const { rows, summary, courses } = await loadLeaderTrack();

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
            Leaders whose roles have no targeted course yet are listed but left out of the
            percentage. Target a course at the role under{" "}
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
              {summary.percent === null
                ? "No leaders to count yet"
                : `${summary.percent}% trained (${summary.trained} of ${summary.counted})`}
            </h3>
          </CardTitle>
          <CardDescription>
            {summary.counted === 0
              ? courses.length === 0
                ? "No published course is targeted at a district leader role yet."
                : "Nobody holds a district leader role with a targeted course yet."
              : summary.meetsTarget
                ? `Target of ${summary.target}% reached.`
                : `${summary.needed} more to train for ${summary.target}%.`}
            {summary.uncounted > 0
              ? ` ${summary.uncounted} listed without a course for their role.`
              : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {summary.byRole.length > 0 ? (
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
          <ExternalButtonLink
            href="/api/admin/leaders?format=csv"
            variant="outline"
            className="w-full md:w-auto"
          >
            Export CSV
          </ExternalButtonLink>
        </CardContent>
      </Card>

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
