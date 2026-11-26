import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PreviewBanner } from "@/components/admin/course-editor/preview-banner";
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
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  flattenLessons,
  formatReadingTime,
  getLockedLessonIds,
  getNextLesson,
  readingTimeSeconds,
  withoutReadingText,
} from "@/lib/courses";
import { getQuizStateFor } from "@/lib/lesson-activity";
import { prisma } from "@/lib/prisma";
import {
  ensureCourseProgress,
  getLessonWithCourse,
  getUserLessonProgress,
  mapLessonProgress,
} from "@/lib/queries";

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
    select: { completedAt: true },
  });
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
  const isVideo = lessonData.type === "VIDEO";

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
              lessonId={lessonData.id}
              durationSeconds={lessonData.durationSeconds}
              initialPosition={currentProgress?.maxPositionSeconds ?? 0}
              initialPlayedSeconds={currentProgress?.playedSeconds ?? 0}
              initialMaxPosition={currentProgress?.maxPositionSeconds ?? 0}
              trackProgress={!preview}
            />
          ) : lessonData.mediaType === "YOUTUBE" && lessonData.youtubeId ? (
            <YouTubePlayer
              youtubeId={lessonData.youtubeId}
              lessonId={lessonData.id}
              durationSeconds={lessonData.durationSeconds}
              initialPosition={currentProgress?.maxPositionSeconds ?? 0}
              initialPlayedSeconds={currentProgress?.playedSeconds ?? 0}
              initialMaxPosition={currentProgress?.maxPositionSeconds ?? 0}
              trackProgress={!preview}
            />
          ) : lessonData.mediaType === "VIMEO" && lessonData.vimeoId ? (
            <VimeoPlayer
              vimeoId={lessonData.vimeoId}
              lessonId={lessonData.id}
              durationSeconds={lessonData.durationSeconds}
              initialPosition={currentProgress?.maxPositionSeconds ?? 0}
              initialPlayedSeconds={currentProgress?.playedSeconds ?? 0}
              initialMaxPosition={currentProgress?.maxPositionSeconds ?? 0}
              trackProgress={!preview}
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
        </div>

        <aside>
          <h3 className="mb-3 hidden font-semibold md:block">Lessons</h3>
          <LessonOutlineSidebar
            course={outlineCourse}
            lessonProgressMap={lessonProgressMap}
            currentLessonId={lessonId}
            courseSlug={course.slug}
          />
        </aside>
      </div>
    </div>
  );
}
