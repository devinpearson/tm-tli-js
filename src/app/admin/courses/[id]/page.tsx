import { notFound, redirect } from "next/navigation";

import { CourseEditor, type EditorImpact } from "@/components/admin/course-editor";
import { ButtonLink } from "@/components/ui/button-link";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { loadCourseImpact } from "@/lib/course-editing";
import { prisma } from "@/lib/prisma";
import { getCourseAdmin } from "@/lib/queries";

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
  const impact = await loadEditorImpact(course.id);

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
        </div>
        <ButtonLink href={`/courses/${course.slug}`} variant="outline" className="w-full md:w-auto">
          {course.published ? "View as a learner" : "Preview"}
        </ButtonLink>
      </div>
      {/* Keyed by course so a refresh after saving doesn't reset what's being edited. */}
      <CourseEditor key={course.id} initialCourse={course} impact={impact} />
    </div>
  );
}
