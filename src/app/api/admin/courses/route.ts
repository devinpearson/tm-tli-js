import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/slugify";

const courseSchema = z.object({
  title: z.string().min(1),
  slug: z.string().optional(),
  objectives: z.string().optional(),
  estimatedMinutes: z.number().int().positive().optional(),
  published: z.boolean().optional(),
  minWatchPercent: z.number().int().min(1).max(100).optional(),
  minTotalPlayedSeconds: z.number().int().min(0).nullable().optional(),
  requireAttestation: z.boolean().optional(),
  enforceSequence: z.boolean().optional(),
});

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

export async function GET() {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const courses = await prisma.course.findMany({
    orderBy: { updatedAt: "desc" },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
      _count: { select: { courseProgress: true } },
    },
  });

  return NextResponse.json(courses);
}

export async function POST(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const data = courseSchema.parse(body);
    const slug = data.slug || slugify(data.title);

    const course = await prisma.course.create({
      data: {
        title: data.title,
        slug,
        objectives: data.objectives || null,
        estimatedMinutes: data.estimatedMinutes ?? 60,
        published: data.published ?? false,
        minWatchPercent: data.minWatchPercent ?? 90,
        minTotalPlayedSeconds: data.minTotalPlayedSeconds ?? null,
        requireAttestation: data.requireAttestation ?? true,
        enforceSequence: data.enforceSequence ?? false,
      },
    });

    return NextResponse.json(course, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid course data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to create course" }, { status: 500 });
  }
}
