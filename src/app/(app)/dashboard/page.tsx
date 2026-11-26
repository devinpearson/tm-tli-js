import { redirect } from "next/navigation";
import { CertificateLink } from "@/components/certificates/certificate-link";

import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { auth } from "@/lib/auth";
import {
  computeCoursePercent,
  formatStatus,
  getContinueTarget,
  getEstimatedDurationLabel,
} from "@/lib/courses";
import { getDashboardData, mapLessonProgress } from "@/lib/queries";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { courses, courseProgressList, lessonProgressList } = await getDashboardData(
    session.user.id,
  );
  const progressByCourse = new Map(courseProgressList.map((item) => [item.courseId, item]));
  const lessonProgressMap = mapLessonProgress(lessonProgressList);

  let continueCard: {
    courseTitle: string;
    lessonTitle: string;
    moduleTitle: string;
    percent: number;
    href: string;
  } | null = null;

  for (const course of courses) {
    const courseProgress = progressByCourse.get(course.id);
    if (courseProgress?.status === "COMPLETED") continue;

    const lesson = getContinueTarget(course, courseProgress ?? null, lessonProgressMap);
    if (!lesson) continue;

    const moduleTitle =
      course.modules.find((module) => module.lessons.some((item) => item.id === lesson.id))
        ?.title ?? "Course";

    continueCard = {
      courseTitle: course.title,
      lessonTitle: lesson.title,
      moduleTitle,
      percent: computeCoursePercent(course, lessonProgressMap),
      href: `/courses/${course.slug}/lessons/${lesson.id}`,
    };
    break;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">
          Welcome back{session.user.name ? `, ${session.user.name.split(" ")[0]}` : ""}
        </h2>
        <p className="mt-1 text-muted-foreground">
          Continue your Toastmasters leadership training.
        </p>
      </div>

      {continueCard ? (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle>Continue where you left off</CardTitle>
            <CardDescription>
              {continueCard.courseTitle} · {continueCard.moduleTitle}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="font-medium">{continueCard.lessonTitle}</p>
              <div className="mt-3 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Course progress</span>
                  <span>{continueCard.percent}%</span>
                </div>
                <Progress value={continueCard.percent} />
              </div>
            </div>
            <ButtonLink href={continueCard.href} className="w-full">
              Continue
            </ButtonLink>
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-3">
        <h3 className="text-lg font-semibold">Your courses</h3>
        {courses.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-sm text-muted-foreground">
              No published courses yet. Check back soon.
            </CardContent>
          </Card>
        ) : (
          courses.map((course) => {
            const courseProgress = progressByCourse.get(course.id);
            const percent = computeCoursePercent(course, lessonProgressMap);
            const status = courseProgress?.status ?? "NOT_STARTED";

            return (
              <Card key={course.id}>
                <CardHeader className="gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-lg">{course.title}</CardTitle>
                      <CardDescription>
                        {getEstimatedDurationLabel(course)} estimated
                      </CardDescription>
                    </div>
                    <Badge variant={status === "COMPLETED" ? "default" : "secondary"}>
                      {formatStatus(status)}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Progress</span>
                      <span>{percent}%</span>
                    </div>
                    <Progress value={percent} />
                  </div>
                  <ButtonLink href={`/courses/${course.slug}`} variant="outline" className="w-full">
                    Open course
                  </ButtonLink>
                  {status === "COMPLETED" ? (
                    <CertificateLink
                      courseId={course.id}
                      userId={session.user.id}
                      className="w-full"
                    />
                  ) : null}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
