/**
 * Quiz rules: grading an attempt, what the learner may see before and after submitting, the
 * attempt limit, and what makes a quiz valid in the editor. No database access here, so the
 * tests run without DATABASE_URL.
 *
 * Grading: each question is right only when the learner chose exactly its set of correct options
 * (for a single-answer question, the one correct option; for a multiple-answer question, all the
 * correct ones and none of the others). The score is the share of questions right, rounded to a
 * whole percent (Math.round, halves up). The attempt passes when the score is at least the
 * lesson's pass mark.
 */

export type QuizOptionDef = { id: string; text: string; correct: boolean; sortOrder: number };

export type QuizQuestionDef = {
  id: string;
  prompt: string;
  explanation: string | null;
  allowMultiple: boolean;
  sortOrder: number;
  options: QuizOptionDef[];
};

/** Option ids chosen, by question id. This is what QuizAttempt.answers stores. */
export type QuizAnswers = Record<string, string[]>;

/** A question as the learner sees it before submitting: no `correct`, no explanation. */
export type PublicQuizQuestion = {
  id: string;
  prompt: string;
  allowMultiple: boolean;
  options: { id: string; text: string }[];
};

function bySortOrder<T extends { sortOrder: number }>(items: T[]): T[] {
  return items.slice().sort((a, b) => a.sortOrder - b.sortOrder);
}

/** The questions with everything that would give the answers away removed. */
export function toPublicQuestions(questions: QuizQuestionDef[]): PublicQuizQuestion[] {
  return bySortOrder(questions).map((question) => ({
    id: question.id,
    prompt: question.prompt,
    allowMultiple: question.allowMultiple,
    options: bySortOrder(question.options).map((option) => ({ id: option.id, text: option.text })),
  }));
}

/**
 * The answers kept for grading: per question, only ids of that question's own options, each
 * once, and at most one for a single-answer question (more than one is treated as no answer).
 * Answers to questions that aren't in the quiz are dropped.
 */
export function normalizeAnswers(questions: QuizQuestionDef[], answers: QuizAnswers): QuizAnswers {
  const kept: QuizAnswers = {};
  for (const question of questions) {
    const raw = answers[question.id];
    if (!Array.isArray(raw)) continue;
    const valid = new Set(question.options.map((option) => option.id));
    const chosen = [...new Set(raw.filter((id) => typeof id === "string" && valid.has(id)))];
    if (!question.allowMultiple && chosen.length > 1) continue;
    if (chosen.length > 0) kept[question.id] = chosen;
  }
  return kept;
}

export type QuestionResult = {
  questionId: string;
  correct: boolean;
  chosenOptionIds: string[];
  /** Shown only when answers are revealed (see revealAnswers). */
  correctOptionIds: string[] | null;
  explanation: string | null;
};

export type QuizGrade = {
  correctCount: number;
  questionCount: number;
  scorePercent: number;
  passed: boolean;
  results: QuestionResult[];
};

/** Whole percent, halves up; 0 for an empty quiz. */
export function scorePercent(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 100);
}

/** Grades answers against the questions. `answers` should already be normalized. */
export function gradeQuiz(
  questions: QuizQuestionDef[],
  answers: QuizAnswers,
  passPercent: number,
): QuizGrade {
  const ordered = bySortOrder(questions);
  const results = ordered.map((question) => {
    const chosen = answers[question.id] ?? [];
    const correctIds = bySortOrder(question.options)
      .filter((option) => option.correct)
      .map((option) => option.id);
    const chosenSet = new Set(chosen);
    const correct =
      correctIds.length > 0 &&
      chosenSet.size === correctIds.length &&
      correctIds.every((id) => chosenSet.has(id));
    return {
      questionId: question.id,
      correct,
      chosenOptionIds: chosen,
      correctOptionIds: correctIds,
      explanation: question.explanation,
    };
  });
  const correctCount = results.filter((result) => result.correct).length;
  const score = scorePercent(correctCount, ordered.length);
  return {
    correctCount,
    questionCount: ordered.length,
    scorePercent: score,
    passed: ordered.length > 0 && score >= passPercent,
    results,
  };
}

/** Attempts left; null means unlimited. Never below 0. */
export function attemptsRemaining(maxAttempts: number | null, used: number): number | null {
  if (maxAttempts === null) return null;
  return Math.max(0, maxAttempts - used);
}

/**
 * Whether the learner may see which options were correct. Not while they can still try again
 * without having passed, or a retry would just copy the answers; once they've passed, or have no
 * attempts left, they see them. The explanations are shown after every attempt.
 */
export function revealAnswers(input: {
  passedEver: boolean;
  maxAttempts: number | null;
  attemptsUsed: number;
}): boolean {
  if (input.passedEver) return true;
  return attemptsRemaining(input.maxAttempts, input.attemptsUsed) === 0;
}

/** The grade as the learner may see it: correct options hidden unless revealed. */
export function feedbackFor(grade: QuizGrade, reveal: boolean): QuestionResult[] {
  return grade.results.map((result) => (reveal ? result : { ...result, correctOptionIds: null }));
}

/** The best attempt (highest score, earliest on a tie), or null. */
export function bestAttempt<T extends { scorePercent: number; createdAt: Date }>(
  attempts: T[],
): T | null {
  let best: T | null = null;
  for (const attempt of attempts) {
    if (
      !best ||
      attempt.scorePercent > best.scorePercent ||
      (attempt.scorePercent === best.scorePercent && attempt.createdAt < best.createdAt)
    ) {
      best = attempt;
    }
  }
  return best;
}

/** Reads QuizAttempt.answers back, ignoring anything that isn't `{ [questionId]: string[] }`. */
export function parseStoredAnswers(value: unknown): QuizAnswers {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const answers: QuizAnswers = {};
  for (const [key, ids] of Object.entries(value)) {
    if (Array.isArray(ids)) answers[key] = ids.filter((id): id is string => typeof id === "string");
  }
  return answers;
}

// --- Editor validation -----------------------------------------------------------------------

export type QuestionDraft = {
  prompt: string;
  allowMultiple: boolean;
  options: { text: string; correct: boolean }[];
};

export const MAX_QUIZ_OPTIONS = 10;

/** What's wrong with one question, or null. The admin API enforces the same rules. */
export function questionProblem(question: QuestionDraft): string | null {
  if (!question.prompt.trim()) return "Write the question.";
  if (question.options.length < 2) return "Give the question at least two options.";
  if (question.options.length > MAX_QUIZ_OPTIONS) {
    return `A question can have at most ${MAX_QUIZ_OPTIONS} options.`;
  }
  if (question.options.some((option) => !option.text.trim())) return "Fill in every option.";
  const correct = question.options.filter((option) => option.correct).length;
  if (correct === 0) return "Mark the correct option.";
  if (!question.allowMultiple && correct > 1) {
    return "A single-answer question has exactly one correct option. Allow several answers, or untick the others.";
  }
  return null;
}

/** What stops a quiz being taken, or null: it needs at least one question, each valid. */
export function quizProblem(questions: QuestionDraft[]): string | null {
  if (questions.length === 0)
    return "Add at least one question: learners can't pass a quiz without any.";
  const index = questions.findIndex((question) => questionProblem(question) !== null);
  if (index >= 0) return `Question ${index + 1}: ${questionProblem(questions[index])}`;
  return null;
}

/** "3 attempts" / "Unlimited attempts". */
export function attemptLimitLabel(maxAttempts: number | null): string {
  if (maxAttempts === null) return "Unlimited attempts";
  return `${maxAttempts} attempt${maxAttempts === 1 ? "" : "s"}`;
}
