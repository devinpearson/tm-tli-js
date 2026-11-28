import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PreviewBanner } from "@/components/admin/course-editor/preview-banner";
import { CertificateLink } from "@/components/certificates/certificate-link";
import { AttestationForm } from "@/components/course/attestation-form";
import { CompletionImpactNote } from "@/components/course/completion-impact";
import { CourseOutline } from "@/components/course/course-outline";
import { RetakeCard } from "@/components/course/retake-card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Progress } from "@/components/ui/progress";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  completionImpactMessage,
  formatCompletionDate,
  loadCompletionImpact,
} from "@/lib/completion-impact";
import { changedAfterCompletionLabel } from "@/lib/course-impact";
import {
  ESTIMATE_SOURCE_NOTES,
  estimatedDurationSource,
  flattenLessons,
  formatStatus,
  getContinueTarget,
  getEstimatedDurationLabel,
  getLearnerCourseState,
  getOutstandingRequirements,
  type OutstandingRequirement,
} from "@/lib/courses";
import {
  ensureCourseProgress,
  getCourseBySlug,
  getUserCourseProgress,
  getUserLessonProgress,
  loadVideoFileBytes,
  mapLessonProgress,
} from "@/lib/queries";
import { forWhomLabel } from "@/lib/recommendations";
import {
  formatRoundDate,
  getCurrentRound,
  getRetakeRound,
  getRoundForCompletion,
} from "@/lib/training-rounds";
import { courseVideoDataLabel } from "@/lib/video-data";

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
  const [lessonProgressList, videoFileBytes] = await Promise.all([
    getUserLessonProgress(session.user.id, lessonIds),
    loadVideoFileBytes(flattenLessons(course)),
  ]);
  const lessonProgressMap = mapLessonProgress(lessonProgressList);
  // "about 40 MB of video", for learners deciding whether to wait for Wi-Fi (backlog 7.5).
  const videoTotal = courseVideoDataLabel(flattenLessons(course), videoFileBytes);
  // A preview doesn't enrol the admin: no progress row is created, so reports don't count them.
  const courseProgress = preview
    ? await getUserCourseProgress(session.user.id, course.id)
    : await ensureCourseProgress(session.user.id, course);
  // Completed stays completed: Completed and 100%, even if the course gained a lesson since.
  const state = getLearnerCourseState(course, courseProgress, lessonProgressMap);
  const { status, percent, completedAt } = state;
  // What the completion counted for: the roles, the club and where the club stands now.
  const impactMessage =
    completedAt && !preview
      ? completionImpactMessage(await loadCompletionImpact(session.user.id, course))
      : null;
  // Without a completion record to read, fall back to the round alone.
  const completedRound =
    course.officerTraining && completedAt && !impactMessage
      ? await getRoundForCompletion(new Date(completedAt))
      : null;
  const continueLesson = getContinueTarget(course, courseProgress, lessonProgressMap);
  // What's still needed to complete it, in the learner's words (empty once completed).
  const outstanding = getOutstandingRequirements(course, lessonProgressMap, courseProgress);
  // Officer training counts per round: offer to start again once a new round has begun.
  const retakeRound = preview ? null : await getRetakeRound(session.user.id, course.id);
  const currentRoundNow = course.officerTraining ? await getCurrentRound() : null;
  const lessonsCompleteExceptAttestation = outstanding.every((item) => item.kind === "attestation");
  const showAttestation =
    !preview &&
    !!courseProgress &&
    course.requireAttestation &&
    !courseProgress.completedAt &&
    lessonsCompleteExceptAttestation;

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
          Estimated {getEstimatedDurationLabel(course)}
          {estimatedDurationSource(course) === "none"
            ? null
            : ` (${ESTIMATE_SOURCE_NOTES[estimatedDurationSource(course)]})`}
          {videoTotal ? ` · ${videoTotal}` : null} · {forWhomLabel(course.targetRoles)}
        </p>
        {/* "Did it count?": which round this course counts for. Once completed, what it counted
            for is on the completion card (this line stays only without a completion record). */}
        {course.officerTraining && !preview && !impactMessage ? (
          <p className="text-sm">
            {completedAt ? (
              completedRound ? (
                <>Counted as officer training for {completedRound.name}.</>
              ) : (
                <>Completed outside a training round, so it didn't count for one.</>
              )
            ) : currentRoundNow ? (
              <>
                Counts as officer training for {currentRoundNow.name} if you finish by{" "}
                {formatRoundDate(currentRoundNow.endsOn)}.
              </>
            ) : (
              <>Counts as officer training when finished during a training round.</>
            )}
          </p>
        ) : null}
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Overall progress</span>
            <span>{percent}%</span>
          </div>
          <Progress value={percent} aria-label="Overall progress" />
        </div>
        {continueLesson ? (
          <ButtonLink
            href={`/courses/${course.slug}/lessons/${continueLesson.id}`}
            className="w-full md:w-auto"
          >
            {status === "NOT_STARTED" ? "Start course" : "Continue"}
          </ButtonLink>
        ) : null}
        {!state.completed && outstanding.length > 0 ? (
          <section
            aria-labelledby="whats-left-heading"
            className="space-y-2 rounded-lg border bg-muted/30 px-4 py-3"
          >
            <h3 id="whats-left-heading" className="text-base font-semibold">
              What's left to complete this course
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {outstanding.map((item) => (
                <li key={item.kind === "lesson" ? item.lesson.id : item.kind}>
                  <RequirementText
                    item={item}
                    courseSlug={course.slug}
                    attestationShown={showAttestation}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <CourseOutline
          // Nothing is locked once the course is completed, even behind a lesson added since.
          course={state.completed ? { ...course, enforceSequence: false } : course}
          lessonProgressMap={lessonProgressMap}
          courseSlug={course.slug}
          videoFileBytes={videoFileBytes}
        />

        <aside className="space-y-4">
          {showAttestation ? <AttestationForm courseId={course.id} /> : null}
          {retakeRound ? <RetakeCard courseId={course.id} roundName={retakeRound} /> : null}
          {courseProgress?.completedAt ? (
            <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
              <p>Completed on {formatCompletionDate(new Date(courseProgress.completedAt))}</p>
              <CompletionImpactNote message={impactMessage} />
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

/** One line of "What's left": the lesson's title links to it (unless the order keeps it closed). */
function RequirementText({
  item,
  courseSlug,
  attestationShown,
}: {
  item: OutstandingRequirement;
  courseSlug: string;
  attestationShown: boolean;
}) {
  if (item.kind === "attestation" && attestationShown) {
    return (
      <a href="#attestation" className="font-medium text-primary underline underline-offset-4">
        {item.text}
      </a>
    );
  }
  if (item.kind !== "lesson") return <>{item.text}</>;
  return (
    <>
      {item.before}{" "}
      {item.locked ? (
        <span className="font-medium">{item.lesson.title}</span>
      ) : (
        <Link
          href={`/courses/${courseSlug}/lessons/${item.lesson.id}`}
          className="font-medium text-primary underline underline-offset-4"
        >
          {item.lesson.title}
        </Link>
      )}
      {item.after}
      {item.locked ? (
        <span className="text-muted-foreground"> · unlocks after the lessons before it</span>
      ) : null}
    </>
  );
}
