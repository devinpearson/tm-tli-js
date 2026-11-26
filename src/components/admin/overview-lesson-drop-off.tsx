import { OverviewLegend } from "@/components/admin/overview-course-status";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CourseRef, CourseStatusSummary, LessonDropOff } from "@/lib/admin-stats";
import { cn } from "@/lib/utils";

const SWATCHES = [
  { label: "Started", className: "bg-foreground/30" },
  { label: "Completed", className: "bg-primary" },
] as const;

function Bar({ value, of, className }: { value: number; of: number; className: string }) {
  return (
    <div className="h-2 w-full rounded-r-[4px] bg-foreground/5">
      {value > 0 ? (
        <div
          className={cn("h-full rounded-r-[4px]", className)}
          style={{ width: `${Math.min(100, (value / of) * 100)}%` }}
        />
      ) : null}
    </div>
  );
}

/**
 * For one course, how many enrolled learners started and completed each lesson, in course order,
 * so an admin can see where people stop. The course is picked with the `course` search param.
 */
export function OverviewLessonDropOff({
  courses,
  dropOff,
}: {
  courses: CourseRef[];
  dropOff: { course: CourseStatusSummary; lessons: LessonDropOff[] } | null;
}) {
  return (
    <Card id="drop-off" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Lesson drop-off</CardTitle>
        <CardDescription>
          How many enrolled learners started and completed each lesson, in course order.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!dropOff ? (
          <p className="text-muted-foreground">Publish a course to see lesson drop-off.</p>
        ) : (
          <>
            <form method="get" action="/admin#drop-off" className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
                Course
                <select
                  name="course"
                  defaultValue={dropOff.course.slug}
                  className="h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                >
                  {courses.map((course) => (
                    <option key={course.id} value={course.slug}>
                      {course.title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}
              >
                Show
              </button>
            </form>

            {dropOff.lessons.length === 0 ? (
              <p className="text-muted-foreground">This course has no lessons yet.</p>
            ) : dropOff.course.enrolled === 0 ? (
              <p className="text-muted-foreground">No one has enrolled in this course yet.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <OverviewLegend items={SWATCHES} />
                  <p className="text-xs text-muted-foreground">
                    Bars are out of {dropOff.course.enrolled.toLocaleString("en")} enrolled
                  </p>
                </div>
                <ol className="space-y-3">
                  {dropOff.lessons.map((lesson, index, all) => (
                    <li key={lesson.id} className="space-y-1.5">
                      {index === 0 || all[index - 1].moduleTitle !== lesson.moduleTitle ? (
                        <p className="pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          {lesson.moduleTitle}
                        </p>
                      ) : null}
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0">
                          <span className="text-muted-foreground tabular-nums">
                            {lesson.position}.
                          </span>{" "}
                          {lesson.title}
                          {lesson.required ? null : (
                            <span className="text-muted-foreground"> (optional)</span>
                          )}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {lesson.started} started · {lesson.completed} completed
                        </span>
                      </div>
                      <div aria-hidden className="space-y-0.5">
                        <Bar
                          value={lesson.started}
                          of={dropOff.course.enrolled}
                          className={SWATCHES[0].className}
                        />
                        <Bar
                          value={lesson.completed}
                          of={dropOff.course.enrolled}
                          className={SWATCHES[1].className}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
