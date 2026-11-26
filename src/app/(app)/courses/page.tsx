import Link from "next/link";
import { redirect } from "next/navigation";
import { OfficerTrainingTag } from "@/components/course/officer-training-tag";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { auth } from "@/lib/auth";
import { formatStatus, getEstimatedDurationLabel } from "@/lib/courses";
import { getLearnerCourses, type LearnerCourses } from "@/lib/queries";
import { forWhomLabel } from "@/lib/recommendations";

type Item = LearnerCourses["others"][number];

export default async function CoursesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { officerRole, recommended, others } = await getLearnerCourses(session.user.id);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Courses</h2>
        <p className="mt-1 text-muted-foreground">
          Leadership training for club and district roles. Every course is open to you; the ones for
          your role come first.
        </p>
      </div>

      {!officerRole ? (
        <p className="rounded-lg border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Your officer role isn't set, so no courses are recommended for you yet.{" "}
          <Link href="/profile" className="font-medium text-primary underline underline-offset-4">
            Add your role on your profile
          </Link>
          .
        </p>
      ) : null}

      {recommended.length > 0 ? (
        <section className="space-y-3" aria-labelledby="recommended-heading">
          <h3 id="recommended-heading" className="text-lg font-semibold">
            Recommended for your role ({officerRole})
          </h3>
          {recommended.map((item) => (
            <CourseCard key={item.course.id} item={item} />
          ))}
        </section>
      ) : null}

      {others.length > 0 ? (
        <section className="space-y-3" aria-labelledby="all-courses-heading">
          {recommended.length > 0 ? (
            <h3 id="all-courses-heading" className="text-lg font-semibold">
              Other courses
            </h3>
          ) : (
            <h3 id="all-courses-heading" className="sr-only">
              All courses
            </h3>
          )}
          {others.map((item) => (
            <CourseCard key={item.course.id} item={item} />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function CourseCard({ item }: { item: Item }) {
  const { course, state } = item;
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>{course.title}</CardTitle>
            <CardDescription>
              {getEstimatedDurationLabel(course)} estimated · {forWhomLabel(course.targetRoles)}
              <OfficerTrainingTag officerTraining={course.officerTraining} />
            </CardDescription>
          </div>
          <Badge variant={state.completed ? "default" : "secondary"}>
            {formatStatus(state.status)}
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
            <span>{state.percent}%</span>
          </div>
          <Progress value={state.percent} aria-label={`${course.title} progress`} />
        </div>
        <ButtonLink href={`/courses/${course.slug}`} className="w-full">
          View course
        </ButtonLink>
      </CardContent>
    </Card>
  );
}
