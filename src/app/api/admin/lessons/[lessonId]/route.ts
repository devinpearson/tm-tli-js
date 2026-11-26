import { LessonMediaType, LessonType, Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { MAX_DURATION_SECONDS } from "@/lib/course-editing";
import { parseVimeoId, parseYouTubeId } from "@/lib/lesson-media";
import {
  captionsUrlSchema,
  lessonBodySchema,
  maxAttemptsSchema,
  passPercentSchema,
  LESSON_TYPE_LOCKED_MESSAGE as TYPE_LOCKED_MESSAGE,
  transcriptSchema,
} from "@/lib/lesson-schema";
import { prisma } from "@/lib/prisma";
import { isBlankOrSafeUrl, safeUrlError } from "@/lib/safe-url";

const lessonSchema = z
  .object({
    title: z.string().trim().min(1, "Lesson title is required").optional(),
    /** Only while no learner has progress or a quiz attempt on the lesson. */
    type: z.nativeEnum(LessonType).optional(),
    body: lessonBodySchema.optional(),
    passPercent: passPercentSchema.optional(),
    maxAttempts: maxAttemptsSchema.optional(),
    mediaType: z.nativeEnum(LessonMediaType).optional(),
    vimeoId: z.string().nullable().optional(),
    youtubeId: z.string().nullable().optional(),
    videoUrl: z
      .string()
      .trim()
      .refine(isBlankOrSafeUrl, safeUrlError("Video URL"))
      .nullable()
      .optional(),
    /** VIDEO lessons: WebVTT captions on this site (an upload), and a Markdown transcript. */
    captionsUrl: captionsUrlSchema.optional(),
    transcript: transcriptSchema.optional(),
    durationSeconds: z
      .number("The duration must be a number of seconds.")
      .int("The duration must be whole seconds.")
      .min(0, "The duration can't be negative.")
      .max(MAX_DURATION_SECONDS, "That duration is longer than 24 hours.")
      .optional(),
    sortOrder: z.number().int().optional(),
    required: z.boolean().optional(),
    resourceUrl: z
      .string()
      .trim()
      .refine(isBlankOrSafeUrl, safeUrlError("Lesson link"))
      .nullable()
      .optional(),
    resourceLabel: z
      .string()
      .max(120, "Keep the link label under 120 characters.")
      .nullable()
      .optional(),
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

    if (data.vimeoId?.trim() && !parseVimeoId(data.vimeoId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "That isn't a Vimeo video link or ID",
        path: ["vimeoId"],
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

    if (data.type !== undefined) {
      const current = await prisma.lesson.findUnique({
        where: { id: lessonId },
        select: { type: true, _count: { select: { lessonProgress: true, quizAttempts: true } } },
      });
      if (!current) {
        return NextResponse.json({ error: "This lesson no longer exists." }, { status: 404 });
      }
      if (
        current.type !== data.type &&
        current._count.lessonProgress + current._count.quizAttempts > 0
      ) {
        return NextResponse.json({ error: TYPE_LOCKED_MESSAGE }, { status: 409 });
      }
    }

    const lesson = await prisma.lesson.update({
      where: { id: lessonId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.body !== undefined ? { body: data.body?.trim() || null } : {}),
        ...(data.passPercent !== undefined ? { passPercent: data.passPercent } : {}),
        ...(data.maxAttempts !== undefined ? { maxAttempts: data.maxAttempts } : {}),
        ...(data.mediaType !== undefined ? { mediaType: data.mediaType } : {}),
        ...(data.vimeoId !== undefined
          ? { vimeoId: data.vimeoId ? parseVimeoId(data.vimeoId) : null }
          : {}),
        ...(data.youtubeId !== undefined
          ? { youtubeId: data.youtubeId ? parseYouTubeId(data.youtubeId) : null }
          : {}),
        ...(data.videoUrl !== undefined ? { videoUrl: data.videoUrl || null } : {}),
        ...(data.captionsUrl !== undefined ? { captionsUrl: data.captionsUrl || null } : {}),
        ...(data.transcript !== undefined ? { transcript: data.transcript?.trim() || null } : {}),
        ...(data.durationSeconds !== undefined ? { durationSeconds: data.durationSeconds } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        ...(data.required !== undefined ? { required: data.required } : {}),
        ...(data.resourceUrl !== undefined ? { resourceUrl: data.resourceUrl || null } : {}),
        ...(data.resourceLabel !== undefined
          ? { resourceLabel: data.resourceLabel?.trim() || null }
          : {}),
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
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return NextResponse.json({ error: "This lesson no longer exists." }, { status: 404 });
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
  // deleteMany: a lesson already deleted (in another tab) is not an error.
  await prisma.lesson.deleteMany({ where: { id: lessonId } });
  return NextResponse.json({ success: true });
}
