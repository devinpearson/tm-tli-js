import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { LessonOutlineSheet, UpNextLink } from "@/components/course/lesson-outline-sheet";
import { LocalVideoPlayer } from "@/components/course/local-video-player";
import { VimeoPlayer } from "@/components/course/vimeo-player";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { auth } from "@/lib/auth";
import { flattenLessons } from "@/lib/courses";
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

  const course = lessonData.module.course;
  if (course.slug !== slug || !course.published) notFound();

  await ensureCourseProgress(session.user.id, course);

  const lessonIds = flattenLessons(course).map((lesson) => lesson.id);
  const lessonProgressList = await getUserLessonProgress(session.user.id, lessonIds);
  const lessonProgressMap = mapLessonProgress(lessonProgressList);
  const currentProgress = lessonProgressMap.get(lessonId);

  const lessons = flattenLessons(course);
  const currentIndex = lessons.findIndex((lesson) => lesson.id === lessonId);
  const nextLesson = currentIndex >= 0 ? lessons[currentIndex + 1] : undefined;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm">
        <Link href={`/courses/${course.slug}`} className="text-primary">
          {course.title}
        </Link>
        <span className="text-muted-foreground">/</span>
        <span className="text-muted-foreground">{lessonData.module.title}</span>
      </div>

      <div className="md:grid md:grid-cols-[minmax(0,1fr)_320px] md:gap-6">
        <div className="space-y-4">
          {lessonData.mediaType === "LOCAL" && lessonData.videoUrl ? (
            <LocalVideoPlayer
              videoUrl={lessonData.videoUrl}
              lessonId={lessonData.id}
              durationSeconds={lessonData.durationSeconds}
              initialPosition={currentProgress?.maxPositionSeconds ?? 0}
              initialPlayedSeconds={currentProgress?.playedSeconds ?? 0}
              initialMaxPosition={currentProgress?.maxPositionSeconds ?? 0}
            />
          ) : lessonData.vimeoId ? (
            <VimeoPlayer
              vimeoId={lessonData.vimeoId}
              lessonId={lessonData.id}
              durationSeconds={lessonData.durationSeconds}
              initialPosition={currentProgress?.maxPositionSeconds ?? 0}
              initialPlayedSeconds={currentProgress?.playedSeconds ?? 0}
              initialMaxPosition={currentProgress?.maxPositionSeconds ?? 0}
            />
          ) : (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
              This lesson is missing a valid video source.
            </div>
          )}

          <div>
            <h2 className="text-xl font-semibold">{lessonData.title}</h2>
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
          />
        </div>

        <aside>
          <h3 className="mb-3 hidden font-semibold md:block">Lessons</h3>
          <LessonOutlineSheet
            course={course}
            lessonProgressMap={lessonProgressMap}
            currentLessonId={lessonId}
            courseSlug={course.slug}
          />
        </aside>
      </div>
    </div>
  );
}
