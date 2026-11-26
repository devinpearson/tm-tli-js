import { LessonMediaType } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { parseYouTubeId } from "@/lib/lesson-media";
import { prisma } from "@/lib/prisma";
import { isBlankOrSafeUrl, safeUrlError } from "@/lib/safe-url";

const lessonSchema = z
  .object({
    title: z.string().min(1, "Lesson title is required").optional(),
    mediaType: z.nativeEnum(LessonMediaType).optional(),
    vimeoId: z.string().nullable().optional(),
    youtubeId: z.string().nullable().optional(),
    videoUrl: z
      .string()
      .trim()
      .refine(isBlankOrSafeUrl, safeUrlError("Video URL"))
      .nullable()
      .optional(),
    durationSeconds: z.number().int().min(0).optional(),
    sortOrder: z.number().int().optional(),
    required: z.boolean().optional(),
    resourceUrl: z
      .string()
      .trim()
      .refine(isBlankOrSafeUrl, safeUrlError("File URL"))
      .nullable()
      .optional(),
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

    if (data.mediaType === LessonMediaType.YOUTUBE && !data.youtubeId?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "YouTube link or ID is required for YouTube lessons",
        path: ["youtubeId"],
      });
    }

    if (data.youtubeId?.trim() && !parseYouTubeId(data.youtubeId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "That isn't a YouTube video link or ID",
        path: ["youtubeId"],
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

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ lessonId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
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
        ...(data.youtubeId !== undefined
          ? { youtubeId: data.youtubeId ? parseYouTubeId(data.youtubeId) : null }
          : {}),
        ...(data.videoUrl !== undefined ? { videoUrl: data.videoUrl || null } : {}),
        ...(data.durationSeconds !== undefined ? { durationSeconds: data.durationSeconds } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        ...(data.required !== undefined ? { required: data.required } : {}),
        ...(data.resourceUrl !== undefined ? { resourceUrl: data.resourceUrl || null } : {}),
        ...(data.resourceLabel !== undefined ? { resourceLabel: data.resourceLabel } : {}),
      },
    });

    return NextResponse.json(lesson);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid lesson data" },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "Unable to update lesson" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ lessonId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { lessonId } = await params;
  await prisma.lesson.delete({ where: { id: lessonId } });
  return NextResponse.json({ success: true });
}
