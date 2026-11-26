import { notFound, redirect } from "next/navigation";

import { CourseEditor } from "@/components/admin/course-editor";
import { auth } from "@/lib/auth";
import { getCourseAdmin } from "@/lib/queries";

export default async function AdminCourseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");

  const { id } = await params;
  const course = await getCourseAdmin(id);
  if (!course) notFound();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{course.title}</h2>
        <p className="mt-1 text-muted-foreground">Edit course content and completion rules.</p>
      </div>
      <CourseEditor initialCourse={course} />
    </div>
  );
}
