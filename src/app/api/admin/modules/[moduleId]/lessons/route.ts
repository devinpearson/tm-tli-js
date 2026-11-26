import { LessonMediaType } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const lessonSchema = z
  .object({
    title: z.string().min(1),
    mediaType: z.nativeEnum(LessonMediaType),
    vimeoId: z.string().optional(),
    videoUrl: z.string().optional(),
    durationSeconds: z.number().int().min(0).optional(),
    sortOrder: z.number().int().optional(),
    required: z.boolean().optional(),
    resourceUrl: z.string().optional(),
    resourceLabel: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mediaType === LessonMediaType.VIMEO && !data.vimeoId?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Vimeo ID is required for Vimeo lessons",
        path: ["vimeoId"],
      });
    }

    if (data.mediaType === LessonMediaType.LOCAL && !data.videoUrl?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Video URL is required for local lessons",
        path: ["videoUrl"],
      });
    }
  });

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { moduleId } = await params;

  try {
    const body = await request.json();
    const data = lessonSchema.parse(body);
    const count = await prisma.lesson.count({ where: { moduleId } });

    const lesson = await prisma.lesson.create({
      data: {
        moduleId,
        title: data.title,
        mediaType: data.mediaType,
        vimeoId: data.mediaType === LessonMediaType.VIMEO ? (data.vimeoId ?? null) : null,
        videoUrl: data.mediaType === LessonMediaType.LOCAL ? (data.videoUrl ?? null) : null,
        durationSeconds: data.durationSeconds ?? 0,
        sortOrder: data.sortOrder ?? count,
        required: data.required ?? true,
        resourceUrl: data.resourceUrl || null,
        resourceLabel: data.resourceLabel || null,
      },
    });

    return NextResponse.json(lesson, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid lesson data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to create lesson" }, { status: 500 });
  }
}
