import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { loadLearnerImpact } from "@/lib/course-impact";
import { prisma } from "@/lib/prisma";
import { getCourseAudienceCounts } from "@/lib/queries";

/**
 * For the course editor: how many learners have completed the course and how many are part-way
 * through (who a change to its requirements affects), and how many learners in its target roles
 * have completed it. Counts only.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const course = await prisma.course.findUnique({
    where: { id },
    select: { id: true, targetRoles: true },
  });
  if (!course) {
    return NextResponse.json({ error: "This course no longer exists." }, { status: 404 });
  }

  const [learners, audienceByCourse] = await Promise.all([
    loadLearnerImpact(prisma, course.id),
    getCourseAudienceCounts([course]),
  ]);
  return NextResponse.json({
    ...learners,
    targetRoles: course.targetRoles,
    audience: audienceByCourse.get(course.id) ?? { audience: 0, completed: 0 },
  });
}
