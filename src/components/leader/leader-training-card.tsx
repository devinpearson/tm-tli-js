import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  holdersLabel,
  ROSTER_STATUS_LABELS,
  type RosterPosition,
  type RosterStatus,
  type RosterSummary,
} from "@/lib/leader-roster";
import {
  LEADER_TRACK_STATUS_LABELS,
  LEADER_TRAINED_TARGET_PERCENT,
  type LeaderTrackRow,
} from "@/lib/leader-track";

const VARIANT: Record<RosterStatus, "default" | "secondary" | "outline" | "destructive"> = {
  trained: "default",
  in_progress: "secondary",
  not_started: "outline",
  no_courses: "outline",
  not_on_tli: "destructive",
};

type Props = {
  own: LeaderTrackRow | null;
  left: { id: string; title: string; slug: string | null }[];
  areaDirectors:
    | null
    | { state: "unavailable" | "none" }
    | { state: "ok"; positions: RosterPosition[]; summary: RosterSummary };
};

/**
 * On the leader page (backlog 7.7): the leader's own training for their leader roles and, for a
 * Division Director, their Area Directors', against the district's 85% target.
 */
export function LeaderTrainingCard({ own, left, areaDirectors }: Props) {
  const target = LEADER_TRAINED_TARGET_PERCENT;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Leaders' own training</h3>
        </CardTitle>
        <CardDescription>
          The district aims for {target}% of its Area Directors, Division Directors and district
          leaders to finish the courses for their role.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <div className="space-y-2">
          <p className="font-medium">You</p>
          {!own || own.status === "no_courses" ? (
            <p className="text-muted-foreground">
              There's no course for your leader role on TLI yet.
            </p>
          ) : (
            <>
              <ul className="space-y-1">
                {own.roles.map((role) => (
                  <li key={role.role} className="flex flex-wrap items-center gap-2">
                    <span>{role.role}</span>
                    <Badge variant={VARIANT[role.status]}>
                      {LEADER_TRACK_STATUS_LABELS[role.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
              {left.length > 0 ? (
                <p className="text-muted-foreground">
                  Still to finish:{" "}
                  {left.map((course, index) => (
                    <span key={course.id}>
                      {index > 0 ? ", " : null}
                      {course.slug ? (
                        <Link href={`/courses/${course.slug}`} className="text-primary">
                          {course.title}
                        </Link>
                      ) : (
                        course.title
                      )}
                    </span>
                  ))}
                </p>
              ) : null}
            </>
          )}
        </div>

        {areaDirectors ? (
          <div className="space-y-2">
            <p className="font-medium">
              Your Area Directors
              {areaDirectors.state === "ok" && areaDirectors.summary.counted > 0
                ? `: ${areaDirectors.summary.trained} of ${areaDirectors.summary.counted} trained (${areaDirectors.summary.percent}%, target ${target}%)`
                : ""}
            </p>
            {areaDirectors.state === "ok" ? (
              areaDirectors.positions.length === 0 ? (
                <p className="text-muted-foreground">No areas listed for your division.</p>
              ) : (
                <ul className="space-y-1" aria-label="Your Area Directors">
                  {areaDirectors.positions.map((position) => (
                    <li
                      key={position.key}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                    >
                      <span className="min-w-0 break-words">
                        <span className="font-medium">{position.label}</span>
                        {position.holders.length > 0 ? ` · ${holdersLabel(position)}` : null}
                      </span>
                      <Badge variant={VARIANT[position.status]}>
                        {ROSTER_STATUS_LABELS[position.status]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <p className="text-muted-foreground">
                Toastmasters' area list couldn't be reached, so your Area Directors can't be listed
                right now.
              </p>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
