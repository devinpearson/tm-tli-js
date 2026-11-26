import { redirect } from "next/navigation";

import { ReportsAdmin } from "@/components/admin/admin-panels";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function AdminReportsPage() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");

  const courses = await prisma.course.findMany({
    orderBy: { title: "asc" },
    select: { id: true, title: true },
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Progress reports</h2>
        <p className="mt-1 text-muted-foreground">
          Filter by course, club, and district. Export CSV for board packs.
        </p>
      </div>
      <ReportsAdmin courses={courses} />
    </div>
  );
}
