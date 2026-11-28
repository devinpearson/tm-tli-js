import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { exportFilename, TERMS_VERSION } from "@/lib/legal";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { createRateLimiter } from "@/lib/rate-limit";

// A download reads every row the person has; a few an hour is plenty for a person and keeps a
// script from hammering the database. In memory: see src/lib/rate-limit.ts.
const exportLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000 });

/**
 * "Download my data" on the profile page: everything stored about the signed-in person, as a
 * JSON file. Only their own rows, and nothing that names anyone else (so no audit log entries,
 * which describe admins' actions).
 */
export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rateLimit = exportLimiter.check(userId);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "You've downloaded your data several times recently. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      memberNumber: true,
      clubNumber: true,
      clubName: true,
      district: true,
      division: true,
      area: true,
      officerRole: true,
      additionalOfficerRoles: true,
      termLabel: true,
      role: true,
      emailReminders: true,
      termsVersion: true,
      termsAcceptedAt: true,
      roleConfirmedAt: true,
      createdAt: true,
      updatedAt: true,
      courseProgress: {
        orderBy: { createdAt: "asc" },
        select: {
          course: { select: { title: true, slug: true } },
          status: true,
          totalPlayedSeconds: true,
          completedAt: true,
          lastReminderAt: true,
          createdAt: true,
          updatedAt: true,
          attestation: { select: { attestedAt: true, statementVersion: true } },
        },
      },
      lessonProgress: {
        orderBy: { updatedAt: "asc" },
        select: {
          lesson: {
            select: { title: true, module: { select: { course: { select: { title: true } } } } },
          },
          playedSeconds: true,
          maxPositionSeconds: true,
          percentComplete: true,
          completed: true,
          updatedAt: true,
        },
      },
      quizAttempts: {
        orderBy: { createdAt: "asc" },
        select: {
          lesson: {
            select: { title: true, module: { select: { course: { select: { title: true } } } } },
          },
          scorePercent: true,
          passed: true,
          answers: true,
          createdAt: true,
        },
      },
      completions: {
        orderBy: { completedAt: "asc" },
        select: {
          courseTitle: true,
          completedAt: true,
          certificateCode: true,
          name: true,
          memberNumber: true,
          clubNumber: true,
          clubName: true,
          district: true,
          division: true,
          area: true,
          officerRole: true,
          additionalOfficerRoles: true,
        },
      },
      uploads: {
        orderBy: { createdAt: "asc" },
        select: { originalName: true, contentType: true, sizeBytes: true, createdAt: true },
      },
    },
  });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const { courseProgress, lessonProgress, quizAttempts, completions, uploads, ...profile } = user;
  const now = new Date();
  const body = {
    exportedAt: now.toISOString(),
    about:
      "Everything TLI Training stores about you. Certificates can be checked at /verify/<certificateCode>.",
    currentTermsVersion: TERMS_VERSION,
    profile,
    courseProgress: courseProgress.map(({ course, ...row }) => ({
      course: course.title,
      courseSlug: course.slug,
      ...row,
    })),
    lessonProgress: lessonProgress.map(({ lesson, ...row }) => ({
      course: lesson.module.course.title,
      lesson: lesson.title,
      ...row,
    })),
    quizAttempts: quizAttempts.map(({ lesson, ...row }) => ({
      course: lesson.module.course.title,
      lesson: lesson.title,
      ...row,
    })),
    completions,
    // Files this person uploaded as an admin (lesson videos, captions, handouts).
    uploads,
  };

  logger.info("Data export downloaded", { route: "/api/account/export", userId });
  return new NextResponse(`${JSON.stringify(body, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFilename(now)}"`,
      "Cache-Control": "no-store",
    },
  });
}
