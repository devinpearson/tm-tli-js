/**
 * Zod pieces shared by the admin lesson routes (create and update): reading and quiz lessons'
 * text and pass marks, and a video lesson's captions and transcript.
 */
import { z } from "zod";

import { isBlankOrSafeUrl } from "@/lib/safe-url";

/** About 15,000 words: far more than a lesson should be, but no limit anyone meets by accident. */
export const MAX_LESSON_BODY = 100_000;

export const lessonBodySchema = z
  .string()
  .max(MAX_LESSON_BODY, "That text is too long for one lesson: split it into several.")
  .nullable();

export const passPercentSchema = z
  .number("The pass mark must be a number.")
  .int("The pass mark must be a whole percent.")
  .min(1, "The pass mark must be at least 1%.")
  .max(100, "The pass mark can't be more than 100%.");

export const maxAttemptsSchema = z
  .number("The attempt limit must be a number.")
  .int("The attempt limit must be a whole number.")
  .min(1, "Allow at least one attempt, or leave it unlimited.")
  .max(100, "Allow at most 100 attempts, or leave it unlimited.")
  .nullable();

/** Why PATCH /api/admin/lessons/[id] refuses to change the type of a lesson learners started. */
export const LESSON_TYPE_LOCKED_MESSAGE =
  "Learners have already started this lesson, so its type can't change: their progress would no longer mean anything. Add a new lesson of the type you want instead, and make this one optional or delete it.";

/**
 * A VIDEO lesson's captions (WebVTT): a path on this site, usually an upload ("/uploads/<name>.vtt").
 * Only this site: the player fetches the file from the page, and the Content-Security-Policy's
 * connect-src lets it reach only this origin. Blank means no captions.
 */
export const CAPTIONS_URL_ERROR =
  "Captions must be a WebVTT file on this site: upload a .vtt file, or enter a path starting with / (not //).";

export function isBlankOrSiteCaptionsUrl(value: string | null | undefined): boolean {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" || (trimmed.startsWith("/") && isBlankOrSafeUrl(trimmed));
}

export const captionsUrlSchema = z
  .string()
  .trim()
  .max(2048, CAPTIONS_URL_ERROR)
  .refine(isBlankOrSiteCaptionsUrl, CAPTIONS_URL_ERROR)
  .nullable();

/** A VIDEO lesson's transcript, in Markdown: the same limit as a lesson's text. */
export const transcriptSchema = z
  .string()
  .max(MAX_LESSON_BODY, "That transcript is too long for one lesson.")
  .nullable();
