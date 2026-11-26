import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { auth } from "@/lib/auth";
import { computeCoursePercent, formatStatus, getEstimatedDurationLabel } from "@/lib/courses";
import { getDashboardData, mapLessonProgress } from "@/lib/queries";

export default async function CoursesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { courses, courseProgressList, lessonProgressList } = await getDashboardData(
    session.user.id,
  );
  const progressByCourse = new Map(courseProgressList.map((item) => [item.courseId, item]));
  const lessonProgressMap = mapLessonProgress(lessonProgressList);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Courses</h2>
        <p className="mt-1 text-muted-foreground">
          Leadership training for club and district roles.
        </p>
      </div>

      <div className="space-y-3">
        {courses.map((course) => {
          const courseProgress = progressByCourse.get(course.id);
          const percent = computeCoursePercent(course, lessonProgressMap);
          const status = courseProgress?.status ?? "NOT_STARTED";

          return (
            <Card key={course.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle>{course.title}</CardTitle>
                    <CardDescription>{getEstimatedDurationLabel(course)} estimated</CardDescription>
                  </div>
                  <Badge variant={status === "COMPLETED" ? "default" : "secondary"}>
                    {formatStatus(status)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {course.objectives ? (
                  <p className="text-sm text-muted-foreground">{course.objectives}</p>
                ) : null}
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Progress</span>
                    <span>{percent}%</span>
                  </div>
                  <Progress value={percent} />
                </div>
                <ButtonLink href={`/courses/${course.slug}`} className="w-full">
                  View course
                </ButtonLink>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
