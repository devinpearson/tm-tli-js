/**
 * Zod schemas for the admin quiz APIs. The rules are questionProblem in src/lib/quiz.ts, so the
 * editor and the server refuse the same things.
 */
import { z } from "zod";

import { MAX_QUIZ_OPTIONS, questionProblem } from "@/lib/quiz";

export const MAX_QUIZ_QUESTIONS = 100;

export const questionSchema = z
  .object({
    prompt: z.string().trim().max(1000, "Keep the question under 1,000 characters."),
    explanation: z
      .string()
      .trim()
      .max(2000, "Keep the explanation under 2,000 characters.")
      .nullable()
      .optional(),
    allowMultiple: z.boolean(),
    options: z
      .array(
        z.object({
          /** An existing option of this question, kept (so stored attempts still point at it). */
          id: z.string().min(1).max(64).optional(),
          text: z.string().trim().max(500, "Keep each option under 500 characters."),
          correct: z.boolean(),
        }),
      )
      .max(MAX_QUIZ_OPTIONS, `A question can have at most ${MAX_QUIZ_OPTIONS} options.`),
  })
  .superRefine((question, ctx) => {
    const problem = questionProblem(question);
    if (problem) ctx.addIssue({ code: "custom", message: problem, path: ["options"] });
  });

export type QuestionInput = z.infer<typeof questionSchema>;

/** The question an admin gets from "Add question": valid as it stands, ready to be edited. */
export const NEW_QUESTION: QuestionInput = {
  prompt: "New question",
  explanation: null,
  allowMultiple: false,
  options: [
    { text: "Option 1", correct: true },
    { text: "Option 2", correct: false },
  ],
};

/** How a question is returned to the editor: options in order. */
export const questionInclude = { options: { orderBy: { sortOrder: "asc" } } } as const;
