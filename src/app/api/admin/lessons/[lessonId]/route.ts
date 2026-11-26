import { LessonMediaType } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const lessonSchema = z
  .object({
    title: z.string().min(1).optional(),
    mediaType: z.nativeEnum(LessonMediaType).optional(),
    vimeoId: z.string().nullable().optional(),
    videoUrl: z.string().nullable().optional(),
    durationSeconds: z.number().int().min(0).optional(),
    sortOrder: z.number().int().optional(),
    required: z.boolean().optional(),
    resourceUrl: z.string().nullable().optional(),
    resourceLabel: z.string().nullable().optional(),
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

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ lessonId: string }> },
) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { lessonId } = await params;

  try {
    const body = await request.json();
    const data = lessonSchema.parse(body);

    const lesson = await prisma.lesson.update({
      where: { id: lessonId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.mediaType !== undefined ? { mediaType: data.mediaType } : {}),
        ...(data.vimeoId !== undefined ? { vimeoId: data.vimeoId } : {}),
        ...(data.videoUrl !== undefined ? { videoUrl: data.videoUrl } : {}),
        ...(data.durationSeconds !== undefined ? { durationSeconds: data.durationSeconds } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        ...(data.required !== undefined ? { required: data.required } : {}),
        ...(data.resourceUrl !== undefined ? { resourceUrl: data.resourceUrl } : {}),
        ...(data.resourceLabel !== undefined ? { resourceLabel: data.resourceLabel } : {}),
      },
    });

    return NextResponse.json(lesson);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid lesson data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to update lesson" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ lessonId: string }> },
) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { lessonId } = await params;
  await prisma.lesson.delete({ where: { id: lessonId } });
  return NextResponse.json({ success: true });
}
