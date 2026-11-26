import { redirect } from "next/navigation";

import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getAllCoursesAdmin } from "@/lib/queries";

export default async function AdminHomePage() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");

  const [courses, users, completedCount] = await Promise.all([
    getAllCoursesAdmin(),
    prisma.user.count(),
    prisma.courseProgress.count({ where: { status: "COMPLETED" } }),
  ]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Courses</CardDescription>
            <CardTitle className="text-3xl">{courses.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Registered users</CardDescription>
            <CardTitle className="text-3xl">{users}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Course completions</CardDescription>
            <CardTitle className="text-3xl">{completedCount}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Quick links</CardTitle>
          <CardDescription>
            Manage courses, review learner progress, and promote admins.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 md:flex-row">
          <ButtonLink href="/admin/courses">Manage courses</ButtonLink>
          <ButtonLink href="/admin/reports" variant="outline">
            View reports
          </ButtonLink>
          <ButtonLink href="/dashboard" variant="outline">
            Take training
          </ButtonLink>
        </CardContent>
      </Card>
    </div>
  );
}
