import { notFound, redirect } from "next/navigation";
import { CertificateLink } from "@/components/certificates/certificate-link";
import { AttestationForm } from "@/components/course/attestation-form";
import { CourseOutline } from "@/components/course/course-outline";
import { RetakeCard } from "@/components/course/retake-card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Progress } from "@/components/ui/progress";
import { auth } from "@/lib/auth";
import {
  computeCoursePercent,
  evaluateCourseCompletion,
  flattenLessons,
  formatStatus,
  getContinueTarget,
  getEstimatedDurationLabel,
} from "@/lib/courses";
import {
  ensureCourseProgress,
  getCourseBySlug,
  getUserLessonProgress,
  mapLessonProgress,
} from "@/lib/queries";
import { getRetakeRound } from "@/lib/training-rounds";

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { slug } = await params;
  const course = await getCourseBySlug(slug);
  if (!course?.published) notFound();

  const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
  const lessonProgressList = await getUserLessonProgress(session.user.id, lessonIds);
  const lessonProgressMap = mapLessonProgress(lessonProgressList);
  const courseProgress = await ensureCourseProgress(session.user.id, course);
  const percent = computeCoursePercent(course, lessonProgressMap);
  const continueLesson = getContinueTarget(course, courseProgress, lessonProgressMap);
  const evaluation = evaluateCourseCompletion(course, lessonProgressMap, courseProgress);
  // Officer training counts per round: offer to start again once a new round has begun.
  const retakeRound = await getRetakeRound(session.user.id, course.id);
  const lessonsCompleteExceptAttestation = evaluation.reasons.every((reason) =>
    reason.includes("attestation"),
  );

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">{course.title}</h2>
          <Badge variant="secondary">{formatStatus(courseProgress.status)}</Badge>
        </div>
        {course.objectives ? <p className="text-muted-foreground">{course.objectives}</p> : null}
        <p className="text-sm text-muted-foreground">
          Estimated {getEstimatedDurationLabel(course)}
        </p>
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Overall progress</span>
            <span>{percent}%</span>
          </div>
          <Progress value={percent} />
        </div>
        {continueLesson ? (
          <ButtonLink
            href={`/courses/${course.slug}/lessons/${continueLesson.id}`}
            className="w-full md:w-auto"
          >
            {courseProgress.status === "NOT_STARTED" ? "Start course" : "Continue"}
          </ButtonLink>
        ) : null}
      </div>

      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <CourseOutline
          course={course}
          lessonProgressMap={lessonProgressMap}
          courseSlug={course.slug}
        />

        <aside className="space-y-4">
          {course.requireAttestation &&
          !courseProgress.completedAt &&
          lessonsCompleteExceptAttestation ? (
            <AttestationForm courseId={course.id} />
          ) : null}
          {retakeRound ? <RetakeCard courseId={course.id} roundName={retakeRound} /> : null}
          {courseProgress.completedAt ? (
            <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
              <p>
                Completed on{" "}
                {new Date(courseProgress.completedAt).toLocaleDateString(undefined, {
                  dateStyle: "medium",
                })}
              </p>
              <CertificateLink courseId={course.id} userId={session.user.id} className="w-full" />
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
