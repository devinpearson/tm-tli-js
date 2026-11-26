import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/slugify";

const courseSchema = z.object({
  title: z.string().min(1).optional(),
  slug: z.string().optional(),
  objectives: z.string().optional(),
  estimatedMinutes: z.number().int().positive().optional(),
  published: z.boolean().optional(),
  minWatchPercent: z.number().int().min(1).max(100).optional(),
  minTotalPlayedSeconds: z.number().int().min(0).nullable().optional(),
  requireAttestation: z.boolean().optional(),
  enforceSequence: z.boolean().optional(),
  officerTraining: z.boolean().optional(),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const course = await prisma.course.findUnique({
    where: { id },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });

  if (!course) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(course);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;

  try {
    const body = await request.json();
    const data = courseSchema.parse(body);

    const course = await prisma.course.update({
      where: { id },
      data: {
        ...(data.title ? { title: data.title } : {}),
        ...(data.slug ? { slug: data.slug } : {}),
        ...(data.title && !data.slug ? { slug: slugify(data.title) } : {}),
        ...(data.objectives !== undefined ? { objectives: data.objectives || null } : {}),
        ...(data.estimatedMinutes !== undefined ? { estimatedMinutes: data.estimatedMinutes } : {}),
        ...(data.published !== undefined ? { published: data.published } : {}),
        ...(data.minWatchPercent !== undefined ? { minWatchPercent: data.minWatchPercent } : {}),
        ...(data.minTotalPlayedSeconds !== undefined
          ? { minTotalPlayedSeconds: data.minTotalPlayedSeconds }
          : {}),
        ...(data.requireAttestation !== undefined
          ? { requireAttestation: data.requireAttestation }
          : {}),
        ...(data.enforceSequence !== undefined ? { enforceSequence: data.enforceSequence } : {}),
        ...(data.officerTraining !== undefined ? { officerTraining: data.officerTraining } : {}),
      },
    });

    return NextResponse.json(course);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid course data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to update course" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  await prisma.course.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
