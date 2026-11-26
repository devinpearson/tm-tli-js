"use client";

import type { LessonProgress } from "@prisma/client";
import { List } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CourseOutline } from "@/components/course/course-outline";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { CourseWithContent } from "@/lib/courses";

export function LessonOutlineSheet({
  course,
  lessonProgressMap,
  currentLessonId,
  courseSlug,
}: {
  course: CourseWithContent;
  lessonProgressMap: Map<string, LessonProgress>;
  currentLessonId: string;
  courseSlug: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="hidden md:block">
        <CourseOutline
          course={course}
          lessonProgressMap={lessonProgressMap}
          currentLessonId={currentLessonId}
          courseSlug={courseSlug}
        />
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          render={
            <Button className="fixed right-4 bottom-24 z-30 min-h-11 shadow-lg md:hidden" size="lg">
              <List className="size-4" />
              Lessons
            </Button>
          }
        />
        <SheetContent side="bottom" className="max-h-[75dvh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Course lessons</SheetTitle>
          </SheetHeader>
          <div className="px-4 pb-6">
            <CourseOutline
              course={course}
              lessonProgressMap={lessonProgressMap}
              currentLessonId={currentLessonId}
              courseSlug={courseSlug}
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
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
        {/* Still a link: the page doesn't reload when the video finishes, and the lesson page
            checks the lock again when it's opened. */}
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
