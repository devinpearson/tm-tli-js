import { LessonMediaType, LessonType } from "@prisma/client";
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
  transcriptSchema,
} from "@/lib/lesson-schema";
import { prisma } from "@/lib/prisma";
import { questionInclude } from "@/lib/quiz-schema";
import { isBlankOrSafeUrl, safeUrlError } from "@/lib/safe-url";

const lessonSchema = z
  .object({
    title: z.string().trim().min(1, "Lesson title is required"),
    type: z.nativeEnum(LessonType).default(LessonType.VIDEO),
    /** VIDEO lessons only. */
    mediaType: z.nativeEnum(LessonMediaType).optional(),
    body: lessonBodySchema.optional(),
    passPercent: passPercentSchema.optional(),
    maxAttempts: maxAttemptsSchema.optional(),
    vimeoId: z.string().optional(),
    youtubeId: z.string().optional(),
    videoUrl: z.string().trim().refine(isBlankOrSafeUrl, safeUrlError("Video URL")).optional(),
    /** VIDEO lessons only: WebVTT captions on this site, and a Markdown transcript. */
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
    resourceUrl: z.string().trim().refine(isBlankOrSafeUrl, safeUrlError("Lesson link")).optional(),
    resourceLabel: z.string().max(120, "Keep the link label under 120 characters.").optional(),
  })
  .superRefine((data, ctx) => {
    // Reading and quiz lessons have no video, so nothing below applies to them.
    if (data.type !== LessonType.VIDEO) return;
    if (!data.mediaType) {
      ctx.addIssue({
        code: "custom",
        message: "Choose where the video is hosted",
        path: ["mediaType"],
      });
      return;
    }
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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { moduleId } = await params;

  try {
    const body = await request.json();
    const data = lessonSchema.parse(body);
    const count = await prisma.lesson.count({ where: { moduleId } });

    const video = data.type === LessonType.VIDEO;
    const mediaType = data.mediaType ?? LessonMediaType.VIMEO;
    const lesson = await prisma.lesson.create({
      data: {
        moduleId,
        title: data.title,
        type: data.type,
        body: video ? null : data.body?.trim() || null,
        passPercent: data.passPercent ?? 80,
        maxAttempts: data.maxAttempts ?? null,
        mediaType,
        vimeoId:
          video && mediaType === LessonMediaType.VIMEO && data.vimeoId
            ? parseVimeoId(data.vimeoId)
            : null,
        youtubeId:
          video && mediaType === LessonMediaType.YOUTUBE && data.youtubeId
            ? parseYouTubeId(data.youtubeId)
            : null,
        videoUrl: video && mediaType === LessonMediaType.LOCAL ? data.videoUrl || null : null,
        // Captions play only in this site's own player (YouTube and Vimeo have their own).
        captionsUrl: video && mediaType === LessonMediaType.LOCAL ? data.captionsUrl || null : null,
        transcript: video ? data.transcript?.trim() || null : null,
        durationSeconds: video ? (data.durationSeconds ?? 0) : 0,
        sortOrder: data.sortOrder ?? count,
        required: data.required ?? true,
        resourceUrl: data.resourceUrl || null,
        resourceLabel: data.resourceLabel?.trim() || null,
      },
      include: { questions: { orderBy: { sortOrder: "asc" }, include: questionInclude } },
    });

    return NextResponse.json(lesson, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid lesson data" },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "Unable to create lesson" }, { status: 500 });
  }
}
