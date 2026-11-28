import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PreviewBanner } from "@/components/admin/course-editor/preview-banner";
import { FinishCourseCard } from "@/components/course/finish-course-card";
import {
  LessonOutlineSheet,
  LessonOutlineSidebar,
  UpNextLink,
} from "@/components/course/lesson-outline-sheet";
import { LocalVideoPlayer } from "@/components/course/local-video-player";
import { MarkReadButton } from "@/components/course/mark-read-button";
import { MarkdownBody } from "@/components/course/markdown-body";
import { QuizPlayer } from "@/components/course/quiz-player";
import { VimeoPlayer } from "@/components/course/vimeo-player";
import { YouTubePlayer } from "@/components/course/youtube-player";
import { ButtonLink, ExternalButtonLink } from "@/components/ui/button-link";
import { Progress } from "@/components/ui/progress";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { completionImpactMessage, loadCompletionImpact } from "@/lib/completion-impact";
import {
  flattenLessons,
  formatReadingTime,
  getLearnerCourseState,
  getLockedLessonIds,
  getNextLesson,
  getOutstandingRequirements,
  isLessonComplete,
  readingTimeSeconds,
  withoutReadingText,
} from "@/lib/courses";
import { getQuizStateFor } from "@/lib/lesson-activity";
import { prisma } from "@/lib/prisma";
import {
  ensureCourseProgress,
  getLessonWithCourse,
  getUserLessonProgress,
  loadVideoFileBytes,
  mapLessonProgress,
} from "@/lib/queries";
import { MOBILE_DATA_HINT, videoDataLabel } from "@/lib/video-data";

export default async function LessonPage({
  params,
}: {
  params: Promise<{ slug: string; lessonId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { slug, lessonId } = await params;
  const lessonData = await getLessonWithCourse(lessonId);
  if (!lessonData) notFound();

  const found = lessonData.module.course;
  if (found.slug !== slug) notFound();
  // Admins can preview a draft; for everyone else it doesn't exist.
  const preview = !found.published;
  if (preview && !(await requireAdmin(session))) notFound();
  // Nothing is recorded in preview (the progress API refuses unpublished courses), so the order
  // can't be enforced: every lesson stays open.
  const course = preview ? { ...found, enforceSequence: false } : found;

  // A preview doesn't enrol the admin, so reports don't count them as a learner.
  if (!preview) await ensureCourseProgress(session.user.id, course);

  const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
  const lessonProgressList = await getUserLessonProgress(session.user.id, lessonIds);
  const lessonProgressMap = mapLessonProgress(lessonProgressList);
  const currentProgress = lessonProgressMap.get(lessonId);

  const lessons = flattenLessons(course);
  // Someone who has completed the course isn't held back by lessons added afterwards.
  const completed = await prisma.courseProgress.findUnique({
    where: { userId_courseId: { userId: session.user.id, courseId: course.id } },
    select: {
      status: true,
      completedAt: true,
      totalPlayedSeconds: true,
      attestation: { select: { id: true } },
    },
  });
  // Completed stays completed: 100% once the course is completed.
  const coursePercent = getLearnerCourseState(course, completed, lessonProgressMap).percent;
  const lessonComplete = isLessonComplete(lessonData, currentProgress, course.minWatchPercent);
  const courseComplete = !!completed?.completedAt;
  const lockedIds = completed?.completedAt
    ? new Set<string>()
    : getLockedLessonIds(course, lessonProgressMap);
  const locked = lockedIds.has(lessonId);
  const unlockWith = locked
    ? getNextLesson(course, lessonProgressMap, course.minWatchPercent)
    : null;
  const currentIndex = lessons.findIndex((lesson) => lesson.id === lessonId);
  const nextLesson = currentIndex >= 0 ? lessons[currentIndex + 1] : undefined;
  const quiz =
    lessonData.type === "QUIZ" && !locked
      ? await getQuizStateFor(lessonData, preview ? null : session.user.id)
      : null;
  // The last lesson of a completed course says what the completion counted for.
  const impact =
    courseComplete && !nextLesson && !preview
      ? completionImpactMessage(await loadCompletionImpact(session.user.id, course))
      : null;
  const isVideo = lessonData.type === "VIDEO";
  // What every video player gets: where to resume, and whether a save completing the lesson is
  // news (it then refreshes this page's data, so the lists and Up next catch up).
  const playerProgress = {
    lessonId: lessonData.id,
    durationSeconds: lessonData.durationSeconds,
    initialPosition: currentProgress?.maxPositionSeconds ?? 0,
    initialPlayedSeconds: currentProgress?.playedSeconds ?? 0,
    initialMaxPosition: currentProgress?.maxPositionSeconds ?? 0,
    initialCompleted: lessonComplete,
    initialCourseCompleted: courseComplete,
    trackProgress: !preview,
  };
  const transcript = isVideo && !locked ? lessonData.transcript?.trim() : null;
  // "12 min video · about 90 MB on mobile data", from uploaded file sizes where we have them.
  const videoFileBytes = await loadVideoFileBytes(lessons);
  const videoData =
    isVideo && !locked ? videoDataLabel(lessonData, videoFileBytes[lessonId]) : null;
  // Vimeo and YouTube let viewers pick a lower quality; an uploaded MP4 has one.
  const qualityHint = videoData && lessonData.mediaType !== "LOCAL";

  // Sent to the browser for the lesson list: reading text replaced by a same-length stand-in.
  const outlineCourse = withoutReadingText(course);

  return (
    <div className="space-y-6">
      {preview ? <PreviewBanner courseId={course.id} /> : null}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <Link href={`/courses/${course.slug}`} className="text-primary">
            {course.title}
          </Link>
          <span className="text-muted-foreground">/</span>
          <span className="text-muted-foreground">{lessonData.module.title}</span>
        </div>
        <LessonOutlineSheet
          course={outlineCourse}
          lessonProgressMap={lessonProgressMap}
          currentLessonId={lessonId}
          courseSlug={course.slug}
          coursePercent={coursePercent}
          videoFileBytes={videoFileBytes}
        />
      </div>

      <div className="md:grid md:grid-cols-[minmax(0,1fr)_320px] md:gap-6">
        <div className="space-y-4">
          {locked ? (
            <div className="space-y-3 rounded-xl border border-dashed p-6 text-sm">
              <p className="font-medium">This lesson is locked</p>
              <p className="text-muted-foreground">
                This course is taken in order. Finish the earlier lessons to unlock this one.
              </p>
              {unlockWith ? (
                <ButtonLink
                  href={`/courses/${course.slug}/lessons/${unlockWith.id}`}
                  className="w-full md:w-auto"
                >
                  Go to {unlockWith.title}
                </ButtonLink>
              ) : null}
            </div>
          ) : lessonData.type === "READING" ? (
            <article className="space-y-6" aria-labelledby="lesson-title">
              <div>
                <h2 id="lesson-title" className="text-2xl font-semibold tracking-tight">
                  {lessonData.title}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Reading · {formatReadingTime(readingTimeSeconds(lessonData.body))}
                </p>
              </div>
              {lessonData.body?.trim() ? (
                <MarkdownBody source={lessonData.body} className="max-w-prose" />
              ) : (
                <p className="text-sm text-muted-foreground">This reading has no text yet.</p>
              )}
              <MarkReadButton
                lessonId={lessonData.id}
                read={currentProgress?.completed ?? false}
                preview={preview}
              />
            </article>
          ) : quiz ? (
            <section className="space-y-6" aria-labelledby="lesson-title">
              <div>
                <h2 id="lesson-title" className="text-2xl font-semibold tracking-tight">
                  {lessonData.title}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">Quiz</p>
              </div>
              {lessonData.body?.trim() ? (
                <MarkdownBody source={lessonData.body} className="max-w-prose" />
              ) : null}
              <QuizPlayer
                lessonId={lessonData.id}
                questions={quiz.questions}
                passPercent={lessonData.passPercent}
                maxAttempts={lessonData.maxAttempts}
                initialAttemptsUsed={quiz.attemptsUsed}
                initialBest={quiz.best}
                initialResult={quiz.lastResult}
                preview={preview}
              />
            </section>
          ) : lessonData.mediaType === "LOCAL" && lessonData.videoUrl ? (
            <LocalVideoPlayer
              videoUrl={lessonData.videoUrl}
              captionsUrl={lessonData.captionsUrl}
              {...playerProgress}
            />
          ) : lessonData.mediaType === "YOUTUBE" && lessonData.youtubeId ? (
            <YouTubePlayer
              youtubeId={lessonData.youtubeId}
              title={lessonData.title}
              dataLabel={videoData}
              {...playerProgress}
            />
          ) : lessonData.mediaType === "VIMEO" && lessonData.vimeoId ? (
            <VimeoPlayer
              vimeoId={lessonData.vimeoId}
              title={lessonData.title}
              dataLabel={videoData}
              {...playerProgress}
            />
          ) : (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
              This lesson is missing a valid video source.
            </div>
          )}

          <div>
            {isVideo || locked ? (
              <h2 className="text-xl font-semibold">{lessonData.title}</h2>
            ) : null}
            {videoData ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {videoData}
                {qualityHint ? <span className="block">{MOBILE_DATA_HINT}</span> : null}
              </p>
            ) : null}
            {transcript ? (
              <details className="group mt-4 rounded-lg border">
                <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 font-medium">
                  Transcript
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    <span className="group-open:hidden">Show</span>
                    <span className="hidden group-open:inline">Hide</span>
                  </span>
                </summary>
                <div className="border-t px-4 py-3">
                  <MarkdownBody source={transcript} className="max-w-prose" />
                </div>
              </details>
            ) : null}
            {lessonData.resourceUrl ? (
              <ExternalButtonLink
                href={lessonData.resourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="outline"
                className="mt-4 w-full md:w-auto"
              >
                {lessonData.resourceLabel ?? "Open resource"}
              </ExternalButtonLink>
            ) : null}
          </div>

          <UpNextLink
            href={nextLesson ? `/courses/${course.slug}/lessons/${nextLesson.id}` : undefined}
            title={nextLesson?.title}
            locked={nextLesson ? lockedIds.has(nextLesson.id) : false}
          />
          {/* The last lesson: point at what finishes the course, usually the attestation, so
              nobody leaves thinking they're done. */}
          {!nextLesson && !preview ? (
            <FinishCourseCard
              courseSlug={course.slug}
              courseComplete={courseComplete}
              impact={impact}
              outstanding={getOutstandingRequirements(course, lessonProgressMap, completed)}
            />
          ) : null}
        </div>

        <aside aria-labelledby="course-lessons-heading">
          <div className="mb-3 hidden space-y-2 md:block">
            <h3 id="course-lessons-heading" className="font-semibold">
              Lessons
            </h3>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Course progress</span>
              <span>{coursePercent}%</span>
            </div>
            <Progress value={coursePercent} aria-label="Course progress" />
          </div>
          <LessonOutlineSidebar
            course={outlineCourse}
            lessonProgressMap={lessonProgressMap}
            currentLessonId={lessonId}
            courseSlug={course.slug}
            videoFileBytes={videoFileBytes}
          />
        </aside>
      </div>
    </div>
  );
}
