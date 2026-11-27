import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OverviewCourseStatus } from "@/components/admin/overview-course-status";
import {
  OverviewCurrentRound,
  OverviewCurrentRoundSkeleton,
} from "@/components/admin/overview-current-round";
import { OverviewLessonDropOff } from "@/components/admin/overview-lesson-drop-off";
import { OverviewStatTiles } from "@/components/admin/overview-stat-tiles";
import { OverviewWeeklyCompletions } from "@/components/admin/overview-weekly-completions";
import { ButtonLink } from "@/components/ui/button-link";
import { requireAdmin } from "@/lib/admin";
import { getAdminOverview } from "@/lib/admin-stats";
import { auth } from "@/lib/auth";

export default async function AdminHomePage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string | string[] }>;
}) {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const { course } = await searchParams;
  const overview = await getAdminOverview(typeof course === "string" ? course : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Overview</h2>
          <p className="mt-1 text-muted-foreground">
            This round's officer training, enrolments, completions and where learners stop.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/admin/courses" variant="outline">
            Manage courses
          </ButtonLink>
          <ButtonLink href="/admin/reports" variant="outline">
            View reports
          </ButtonLink>
        </div>
      </div>

      <OverviewStatTiles
        learners={overview.learners}
        admins={overview.admins}
        activeLearners={overview.activeLearners}
        recentCompletions={overview.recentCompletions}
        publishedCourses={overview.publishedCourses}
      />

      <Suspense fallback={<OverviewCurrentRoundSkeleton />}>
        <OverviewCurrentRound />
      </Suspense>

      <div className="grid gap-6 lg:grid-cols-2">
        <OverviewCourseStatus courses={overview.courses} />
        <OverviewWeeklyCompletions weeks={overview.weekly} />
      </div>

      <OverviewLessonDropOff courses={overview.courses} dropOff={overview.dropOff} />
    </div>
  );
}
