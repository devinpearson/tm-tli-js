"use client";

import type { LessonProgress } from "@prisma/client";
import { List } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CourseOutline } from "@/components/course/course-outline";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { CourseWithContent } from "@/lib/courses";

type OutlineProps = {
  course: CourseWithContent;
  lessonProgressMap: Map<string, LessonProgress>;
  currentLessonId: string;
  courseSlug: string;
  /** Uploaded video file sizes by lesson id, for the data-use estimate. */
  videoFileBytes?: Record<string, number>;
};

/** The lesson list in the sidebar, on wider screens. */
export function LessonOutlineSidebar(props: OutlineProps) {
  return (
    <div className="hidden md:block">
      <CourseOutline {...props} />
    </div>
  );
}

/**
 * On phones: a "Lessons" button in the lesson's header row that opens the list in a sheet. It sits
 * in the page flow rather than floating, so it never covers the lesson's own buttons.
 */
export function LessonOutlineSheet({
  course,
  lessonProgressMap,
  currentLessonId,
  courseSlug,
  coursePercent,
  videoFileBytes,
}: OutlineProps & { coursePercent: number }) {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button variant="outline" className="min-h-11 shrink-0 md:hidden">
            <List aria-hidden className="size-4" />
            Lessons
          </Button>
        }
      />
      <SheetContent side="bottom" className="max-h-[75dvh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Course lessons</SheetTitle>
          <div className="space-y-2 pt-1">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Course progress</span>
              <span>{coursePercent}%</span>
            </div>
            <Progress value={coursePercent} aria-label="Course progress" />
          </div>
        </SheetHeader>
        <div className="px-4 pb-6">
          <CourseOutline
            course={course}
            lessonProgressMap={lessonProgressMap}
            currentLessonId={currentLessonId}
            courseSlug={courseSlug}
            videoFileBytes={videoFileBytes}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function UpNextLink({
  href,
  title,
  locked = false,
}: {
  href?: string;
  title?: string;
  locked?: boolean;
}) {
  if (!href || !title) return null;

  if (locked) {
    return (
      <div className="rounded-lg border border-dashed bg-muted/30 p-4">
        <p className="text-sm text-muted-foreground">Up next</p>
        {/* Still a link: the lesson page checks the lock again when it's opened. The page's data
            is refreshed when this lesson is completed, which takes this lock away. */}
        <Link href={href} className="mt-1 block text-base font-medium text-primary">
          {title}
        </Link>
        <p className="mt-1 text-xs text-muted-foreground">Unlocks when you finish this lesson.</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-muted/30 p-4">
      <p className="text-sm text-muted-foreground">Up next</p>
      <Link href={href} className="mt-1 block text-base font-medium text-primary">
        {title}
      </Link>
    </div>
  );
}
