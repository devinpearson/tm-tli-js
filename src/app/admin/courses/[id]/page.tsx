import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import {
  type CopySourceCourse,
  CourseEditor,
  type EditorImpact,
} from "@/components/admin/course-editor";
import { CourseAnnouncement } from "@/components/admin/course-editor/course-announcement";
import { DuplicateCourseButton } from "@/components/admin/course-editor/duplicate-course";
import { ButtonLink } from "@/components/ui/button-link";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { loadAnnouncementState } from "@/lib/course-announcement";
import { loadCourseImpact } from "@/lib/course-editing";
import { prisma } from "@/lib/prisma";
import { getCourseAdmin } from "@/lib/queries";
import { getTimeZone } from "@/lib/training-rounds";

/** The other courses and their modules, for "Copy a module from another course". */
async function loadCopySources(courseId: string): Promise<CopySourceCourse[]> {
  const courses = await prisma.course.findMany({
    where: { id: { not: courseId } },
    orderBy: { title: "asc" },
    select: {
      id: true,
      title: true,
      modules: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, title: true, _count: { select: { lessons: true } } },
      },
    },
  });
  return courses.map((course) => ({
    id: course.id,
    title: course.title,
    modules: course.modules.map((module) => ({
      id: module.id,
      title: module.title,
      lessons: module._count.lessons,
    })),
  }));
}

/** Learners with progress per module and per lesson, for the delete confirmations. */
async function loadEditorImpact(courseId: string): Promise<EditorImpact> {
  const [course, byLesson, byModule] = await Promise.all([
    loadCourseImpact(prisma, courseId),
    prisma.lessonProgress.groupBy({
      by: ["lessonId"],
      where: { lesson: { module: { courseId } } },
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ moduleId: string; learners: number }>>`
      SELECT l."moduleId", count(DISTINCT lp."userId")::int AS learners
      FROM "LessonProgress" lp
      JOIN "Lesson" l ON l.id = lp."lessonId"
      JOIN "Module" m ON m.id = l."moduleId"
      WHERE m."courseId" = ${courseId}
      GROUP BY l."moduleId"
    `,
  ]);
  return {
    course,
    learnersByLesson: Object.fromEntries(byLesson.map((row) => [row.lessonId, row._count._all])),
    learnersByModule: Object.fromEntries(byModule.map((row) => [row.moduleId, row.learners])),
  };
}

export default async function AdminCourseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const { id } = await params;
  const course = await getCourseAdmin(id);
  if (!course) notFound();
  const [impact, copySources, announcement, copiedFrom] = await Promise.all([
    loadEditorImpact(course.id),
    loadCopySources(course.id),
    loadAnnouncementState(course.id),
    course.copiedFromId
      ? prisma.course.findUnique({
          where: { id: course.copiedFromId },
          select: { id: true, title: true },
        })
      : null,
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{course.title}</h2>
          <p className="mt-1 text-muted-foreground">
            Edit course content and completion rules.{" "}
            {course.published
              ? "This course is published: learners see changes straight away."
              : "This course is a draft: only admins can open it, through Preview."}
          </p>
          {copiedFrom ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Duplicated from{" "}
              <Link href={`/admin/courses/${copiedFrom.id}`} className="underline">
                {copiedFrom.title}
              </Link>
              .
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2 md:flex-row">
          <DuplicateCourseButton courseId={course.id} title={course.title} />
          <ButtonLink
            href={`/courses/${course.slug}`}
            variant="outline"
            className="w-full md:w-auto"
          >
            {course.published ? "View as a learner" : "Preview"}
          </ButtonLink>
        </div>
      </div>
      {announcement && announcement.block !== "no_roles" ? (
        <CourseAnnouncement
          courseId={course.id}
          block={announcement.block}
          audience={announcement.audience}
          recipients={announcement.recipients}
          alreadyStarted={announcement.alreadyStarted}
          optedOut={announcement.optedOut}
          announced={
            announcement.announcedAt
              ? `${new Intl.DateTimeFormat("en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: getTimeZone(),
                }).format(announcement.announcedAt)}${
                  announcement.announcedByName ? ` by ${announcement.announcedByName}` : ""
                }`
              : null
          }
        />
      ) : null}
      {/* Keyed by course so a refresh after saving doesn't reset what's being edited. */}
      <CourseEditor
        key={course.id}
        initialCourse={{
          ...course,
          publishAt: course.publishAt?.toISOString() ?? null,
          unpublishAt: course.unpublishAt?.toISOString() ?? null,
        }}
        impact={impact}
        timeZone={getTimeZone()}
        copySources={copySources}
      />
    </div>
  );
}
