import { redirect } from "next/navigation";

import { CourseList, CreateCourseForm } from "@/components/admin/course-forms";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { scheduleLabels } from "@/lib/course-schedule";
import { getAllCoursesAdmin, getCourseAudienceCounts } from "@/lib/queries";
import { getTimeZone } from "@/lib/training-rounds";

export default async function AdminCoursesPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const courses = await getAllCoursesAdmin();
  const audience = await getCourseAudienceCounts(courses);
  const timeZone = getTimeZone();
  const now = new Date();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Courses</h2>
        <p className="mt-1 text-muted-foreground">
          Create and publish Toastmasters leadership training courses.
        </p>
      </div>
      <details className="rounded-lg border p-4 text-sm [&_li]:leading-relaxed">
        <summary className="cursor-pointer font-medium">How a course is put together</summary>
        <div className="mt-3 space-y-3 text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">Course → modules → lessons.</span> A
            course is one training programme, such as "Club Officer Essentials". It is split into
            modules (chapters), and each module holds lessons. Each lesson is one video.
          </p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Create the course below with just a title.</li>
            <li>
              On its page, write the objectives and set the completion rules: how much of each video
              must be watched, and whether learners must sign an attestation.
            </li>
            <li>
              Add modules in the order learners should follow them. Each can have introduction text
              and a download, such as a checklist.
            </li>
            <li>
              Add lessons to each module. Give every lesson its video and its length in seconds;
              progress is measured against that length.
            </li>
            <li>Tick Published and save. Until then the course is a draft only admins can see.</li>
          </ol>
          <p>
            A learner completes the course when every required lesson meets the watch requirement
            and, if it's switched on, they've signed the attestation. Optional lessons don't count.
          </p>
        </div>
      </details>
      <CreateCourseForm />
      <CourseList
        courses={courses.map((course) => ({
          ...course,
          audience: audience.get(course.id) ?? { audience: 0, completed: 0 },
          schedule: scheduleLabels(course, timeZone, now).map((label) => `${label} (${timeZone})`),
        }))}
      />
    </div>
  );
}
