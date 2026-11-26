import { redirect } from "next/navigation";

import { ReportsAdmin } from "@/components/admin/admin-panels";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function AdminReportsPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const courses = await prisma.course.findMany({
    orderBy: { title: "asc" },
    select: { id: true, title: true },
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Progress reports</h2>
        <p className="mt-1 text-muted-foreground">
          Each learner's progress in each course they're enrolled in. Filter by course, status,
          officer role, district or club, and export CSV for board packs.
        </p>
      </div>
      <ReportsAdmin courses={courses} />
    </div>
  );
}
