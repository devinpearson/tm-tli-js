import { redirect } from "next/navigation";

import { CourseList, CreateCourseForm } from "@/components/admin/course-forms";
import { auth } from "@/lib/auth";
import { getAllCoursesAdmin } from "@/lib/queries";

export default async function AdminCoursesPage() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");

  const courses = await getAllCoursesAdmin();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Courses</h2>
        <p className="mt-1 text-muted-foreground">
          Create and publish Toastmasters leadership training courses.
        </p>
      </div>
      <CreateCourseForm />
      <CourseList courses={courses} />
    </div>
  );
}
