import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type CourseStatusSummary, formatRate } from "@/lib/admin-stats";

/**
 * Status colours, one ordinal ramp of the foreground tone so they follow light and dark mode:
 * the further along, the stronger. The text beside each bar carries every number too.
 */
export const STATUS_SWATCHES = [
  { key: "notStarted", label: "Not started", className: "bg-foreground/15" },
  { key: "inProgress", label: "In progress", className: "bg-foreground/45" },
  { key: "completed", label: "Completed", className: "bg-primary" },
] as const;

export function OverviewLegend({
  items,
}: {
  items: readonly { label: string; className: string }[];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span aria-hidden className={`size-2.5 rounded-full ${item.className}`} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function StatusBar({ course }: { course: CourseStatusSummary }) {
  return (
    <div aria-hidden className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
      {STATUS_SWATCHES.map((swatch) => {
        const value = course[swatch.key];
        if (value === 0) return null;
        return (
          <div
            key={swatch.key}
            className={swatch.className}
            style={{ width: `${(value / course.enrolled) * 100}%` }}
          />
        );
      })}
    </div>
  );
}

/** Enrolled, not started, in progress and completed per published course. */
export function OverviewCourseStatus({ courses }: { courses: CourseStatusSummary[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Courses</CardTitle>
        <CardDescription>
          Where enrolled learners are now. A learner is enrolled once they open the course.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {courses.length === 0 ? (
          <p className="text-muted-foreground">
            No published courses yet.{" "}
            <Link href="/admin/courses" className="underline underline-offset-4">
              Publish a course
            </Link>{" "}
            to see learner progress here.
          </p>
        ) : (
          <>
            <OverviewLegend items={STATUS_SWATCHES} />
            <ul className="divide-y divide-border">
              {courses.map((course) => (
                <li key={course.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      href={`/admin?course=${encodeURIComponent(course.slug)}#drop-off`}
                      className="min-w-0 font-medium underline-offset-4 hover:underline"
                    >
                      {course.title}
                    </Link>
                    <span className="shrink-0 text-sm">
                      <span className="font-semibold">{formatRate(course.completionRate)}</span>{" "}
                      <span className="text-muted-foreground">completed</span>
                    </span>
                  </div>
                  {course.enrolled > 0 ? <StatusBar course={course} /> : null}
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {course.enrolled === 0
                      ? "No one enrolled yet"
                      : `${course.enrolled} enrolled · ${course.notStarted} not started · ${course.inProgress} in progress · ${course.completed} completed`}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
