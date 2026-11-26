import { notFound, redirect } from "next/navigation";
import { PreviewBanner } from "@/components/admin/course-editor/preview-banner";
import { CertificateLink } from "@/components/certificates/certificate-link";
import { AttestationForm } from "@/components/course/attestation-form";
import { CourseOutline } from "@/components/course/course-outline";
import { RetakeCard } from "@/components/course/retake-card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Progress } from "@/components/ui/progress";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { changedAfterCompletionLabel } from "@/lib/course-impact";
import {
  evaluateCourseCompletion,
  flattenLessons,
  formatStatus,
  getContinueTarget,
  getEstimatedDurationLabel,
  getLearnerCourseState,
} from "@/lib/courses";
import {
  ensureCourseProgress,
  getCourseBySlug,
  getUserCourseProgress,
  getUserLessonProgress,
  mapLessonProgress,
} from "@/lib/queries";
import { forWhomLabel } from "@/lib/recommendations";
import { getRetakeRound } from "@/lib/training-rounds";

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { slug } = await params;
  const found = await getCourseBySlug(slug);
  if (!found) notFound();
  // Admins can preview a draft; for everyone else it doesn't exist.
  const preview = !found.published;
  if (preview && !(await requireAdmin(session))) notFound();
  // Nothing is recorded in preview, so the order can't be enforced: every lesson stays open.
  const course = preview ? { ...found, enforceSequence: false } : found;

  const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
  const lessonProgressList = await getUserLessonProgress(session.user.id, lessonIds);
  const lessonProgressMap = mapLessonProgress(lessonProgressList);
  // A preview doesn't enrol the admin: no progress row is created, so reports don't count them.
  const courseProgress = preview
    ? await getUserCourseProgress(session.user.id, course.id)
    : await ensureCourseProgress(session.user.id, course);
  // Completed stays completed: Completed and 100%, even if the course gained a lesson since.
  const state = getLearnerCourseState(course, courseProgress, lessonProgressMap);
  const { status, percent, completedAt } = state;
  const continueLesson = getContinueTarget(course, courseProgress, lessonProgressMap);
  const evaluation = evaluateCourseCompletion(
    course,
    lessonProgressMap,
    courseProgress ?? { totalPlayedSeconds: 0, attestation: null },
  );
  // Officer training counts per round: offer to start again once a new round has begun.
  const retakeRound = preview ? null : await getRetakeRound(session.user.id, course.id);
  const lessonsCompleteExceptAttestation = evaluation.reasons.every((reason) =>
    reason.includes("attestation"),
  );

  return (
    <div className="space-y-6">
      {preview ? <PreviewBanner courseId={course.id} /> : null}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">{course.title}</h2>
          <Badge variant="secondary">{preview ? "Preview" : formatStatus(status)}</Badge>
        </div>
        {course.objectives ? <p className="text-muted-foreground">{course.objectives}</p> : null}
        <p className="text-sm text-muted-foreground">
          Estimated {getEstimatedDurationLabel(course)} · {forWhomLabel(course.targetRoles)}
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
            {status === "NOT_STARTED" ? "Start course" : "Continue"}
          </ButtonLink>
        ) : null}
      </div>

      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <CourseOutline
          // Nothing is locked once the course is completed, even behind a lesson added since.
          course={state.completed ? { ...course, enforceSequence: false } : course}
          lessonProgressMap={lessonProgressMap}
          courseSlug={course.slug}
        />

        <aside className="space-y-4">
          {!preview &&
          courseProgress &&
          course.requireAttestation &&
          !courseProgress.completedAt &&
          lessonsCompleteExceptAttestation ? (
            <AttestationForm courseId={course.id} />
          ) : null}
          {retakeRound ? <RetakeCard courseId={course.id} roundName={retakeRound} /> : null}
          {courseProgress?.completedAt ? (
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
          {completedAt && state.changedSinceCompletion.length > 0 ? (
            <div className="space-y-2 rounded-lg border px-4 py-3 text-sm">
              <p className="font-medium">This course has been updated</p>
              <ul className="space-y-1 text-muted-foreground">
                {state.changedSinceCompletion.map((lesson) => (
                  <li key={lesson.id}>
                    <span className="text-foreground">{lesson.title}</span>:{" "}
                    {changedAfterCompletionLabel(lesson, completedAt).toLowerCase()}.
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground">
                Your completion and certificate stay as they are. Open{" "}
                {state.changedSinceCompletion.length === 1 ? "it" : "them"} whenever you like.
              </p>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
