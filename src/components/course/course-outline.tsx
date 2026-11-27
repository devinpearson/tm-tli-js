import type { LessonProgress } from "@prisma/client";
import {
  CheckCircle2,
  Circle,
  Download,
  FileText,
  HardDrive,
  ListChecks,
  Lock,
  PlayCircle,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ExternalButtonLink } from "@/components/ui/button-link";
import type { CourseWithContent } from "@/lib/courses";
import {
  flattenLessons,
  getLessonPercent,
  getLockedLessonIds,
  isLessonComplete,
  lessonLengthLabel,
  lessonStatusLabel,
  lessonTypeLabel,
} from "@/lib/courses";
import { cn } from "@/lib/utils";
import { videoDataShortLabel } from "@/lib/video-data";

export function CourseOutline({
  course,
  lessonProgressMap,
  currentLessonId,
  courseSlug,
  videoFileBytes,
}: {
  course: CourseWithContent;
  lessonProgressMap: Map<string, LessonProgress>;
  currentLessonId?: string;
  courseSlug: string;
  /** Uploaded video file sizes by lesson id (src/lib/video-data.ts); estimates otherwise. */
  videoFileBytes?: Record<string, number>;
}) {
  const lockedIds = getLockedLessonIds(course, lessonProgressMap);

  return (
    <div className="space-y-4">
      {course.modules.map((module) => (
        <div key={module.id} className="space-y-2">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{module.title}</h3>
            {module.description ? (
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                {module.description}
              </p>
            ) : null}
            {module.resourceUrl ? (
              <ExternalButtonLink
                href={module.resourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                download
                variant="outline"
                className="min-h-11 w-full justify-start gap-2 md:w-auto"
              >
                <Download aria-hidden className="size-4" />
                {module.resourceLabel ?? "Download file"}
              </ExternalButtonLink>
            ) : null}
          </div>
          <div className="space-y-2">
            {module.lessons.map((lesson) => {
              const progress = lessonProgressMap.get(lesson.id);
              const complete = isLessonComplete(lesson, progress, course.minWatchPercent);
              const percent = getLessonPercent(lesson, progress);
              const isCurrent = lesson.id === currentLessonId;
              const notStarted = !complete && (lesson.type === "QUIZ" ? !progress : percent === 0);
              const TypeIcon =
                lesson.type === "READING" ? FileText : lesson.type === "QUIZ" ? ListChecks : null;
              // Videos also say roughly how much mobile data they use.
              const data = videoDataShortLabel(lesson, videoFileBytes?.[lesson.id]);
              const meta = [lessonTypeLabel(lesson.type), lessonLengthLabel(lesson), data]
                .filter(Boolean)
                .join(" · ");

              if (lockedIds.has(lesson.id)) {
                return (
                  <div
                    key={lesson.id}
                    aria-disabled="true"
                    className="flex min-h-11 items-center gap-3 rounded-lg border border-dashed bg-muted/20 px-3 py-3"
                  >
                    <Lock aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-muted-foreground">
                        {lesson.title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {meta} · Locked: finish the lessons above first
                      </p>
                    </div>
                    {!lesson.required ? (
                      <Badge variant="secondary" className="shrink-0">
                        Optional
                      </Badge>
                    ) : null}
                  </div>
                );
              }

              return (
                <Link
                  key={lesson.id}
                  href={`/courses/${courseSlug}/lessons/${lesson.id}`}
                  aria-current={isCurrent ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-lg border px-3 py-3 transition-colors",
                    complete && "border-primary/25 bg-primary/5 hover:bg-primary/10",
                    isCurrent && !complete && "border-primary bg-primary/5",
                    notStarted && !isCurrent && "bg-muted/30 hover:bg-muted/50",
                    !complete && !isCurrent && !notStarted && "hover:bg-muted/50",
                  )}
                >
                  {complete ? (
                    <CheckCircle2
                      aria-hidden
                      className="size-5 shrink-0 fill-primary text-primary-foreground"
                    />
                  ) : isCurrent ? (
                    <PlayCircle aria-hidden className="size-5 shrink-0 text-primary" />
                  ) : (
                    <Circle
                      aria-hidden
                      className="size-5 shrink-0 stroke-[2.5] text-muted-foreground/70"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "truncate text-sm font-medium",
                        notStarted && "text-muted-foreground",
                      )}
                    >
                      {lesson.title}
                    </p>
                    <p
                      className={cn(
                        "text-xs",
                        complete ? "font-medium text-primary" : "text-muted-foreground",
                      )}
                    >
                      {meta}
                      {" · "}
                      {lessonStatusLabel(lesson, progress, course.minWatchPercent)}
                    </p>
                  </div>
                  {TypeIcon ? (
                    <TypeIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  ) : lesson.mediaType === "LOCAL" ? (
                    <HardDrive aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  ) : null}
                  {!lesson.required ? (
                    <Badge variant="secondary" className="shrink-0">
                      Optional
                    </Badge>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
      {flattenLessons(course).length === 0 ? (
        <p className="text-sm text-muted-foreground">No lessons yet.</p>
      ) : null}
    </div>
  );
}
