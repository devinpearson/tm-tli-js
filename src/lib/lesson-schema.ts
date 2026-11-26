/** Zod pieces shared by the admin lesson routes (create and update) for reading and quiz lessons. */
import { z } from "zod";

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
