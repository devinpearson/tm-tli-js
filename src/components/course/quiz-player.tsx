"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { PublicQuizQuestion, QuestionResult } from "@/lib/quiz";
import { cn } from "@/lib/utils";

/** An attempt's outcome as the quiz route returns it (and the lesson page rebuilds on a visit). */
export type QuizResultView = {
  scorePercent: number;
  passed: boolean;
  correctCount: number;
  questionCount: number;
  /** Whether results include the correct options. */
  reveal: boolean;
  results: QuestionResult[];
  preview?: boolean;
};

type Best = { scorePercent: number; passed: boolean } | null;

function attemptsText(used: number, max: number | null): string {
  if (max === null) {
    return `${used} attempt${used === 1 ? "" : "s"} so far · unlimited attempts`;
  }
  const left = Math.max(0, max - used);
  return `${used} of ${max} attempt${max === 1 ? "" : "s"} used · ${left} left`;
}

/**
 * A quiz: the questions (radio buttons, or checkboxes where several answers are right), then the
 * result from the server with feedback per question, and "Try again" while attempts remain. The
 * correct options never reach the browser before an attempt is graded.
 */
export function QuizPlayer({
  lessonId,
  questions,
  passPercent,
  maxAttempts,
  initialAttemptsUsed,
  initialBest,
  initialResult,
  preview = false,
}: {
  lessonId: string;
  questions: PublicQuizQuestion[];
  passPercent: number;
  maxAttempts: number | null;
  initialAttemptsUsed: number;
  initialBest: Best;
  /** The latest attempt, shown when the learner comes back. */
  initialResult: QuizResultView | null;
  preview?: boolean;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<QuizResultView | null>(initialResult);
  const [attemptsUsed, setAttemptsUsed] = useState(initialAttemptsUsed);
  const [best, setBest] = useState<Best>(initialBest);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const formHeadingRef = useRef<HTMLHeadingElement>(null);
  const [focusTarget, setFocusTarget] = useState<"result" | "form" | null>(null);

  useEffect(() => {
    if (focusTarget === "result") resultHeadingRef.current?.focus();
    if (focusTarget === "form") formHeadingRef.current?.focus();
  }, [focusTarget]);

  const left = maxAttempts === null ? null : Math.max(0, maxAttempts - attemptsUsed);
  const canTryAgain = preview || left === null || left > 0;

  function choose(question: PublicQuizQuestion, optionId: string, checked: boolean) {
    setAnswers((current) => {
      const chosen = current[question.id] ?? [];
      if (!question.allowMultiple) return { ...current, [question.id]: [optionId] };
      return {
        ...current,
        [question.id]: checked
          ? [...chosen.filter((id) => id !== optionId), optionId]
          : chosen.filter((id) => id !== optionId),
      };
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const unanswered = questions.findIndex((question) => !(answers[question.id]?.length > 0));
    if (unanswered >= 0) {
      setError(`Answer question ${unanswered + 1} before submitting.`);
      document.getElementById(`question-${questions[unanswered].id}`)?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch(`/api/lessons/${lessonId}/quiz`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" ? data.error : "That didn't submit. Try again.");
        return;
      }
      setResult(data as QuizResultView);
      if (!preview) {
        setAttemptsUsed(data.attemptsUsed);
        setBest(data.best);
        router.refresh();
      }
      setFocusTarget("result");
    } catch {
      setError("The server couldn't be reached. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function tryAgain() {
    setAnswers({});
    setResult(null);
    setError(null);
    setFocusTarget("form");
  }

  const summary = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span>Pass mark {passPercent}%</span>
      {preview ? <span>Preview: attempts aren't recorded</span> : null}
      {!preview ? <span>{attemptsText(attemptsUsed, maxAttempts)}</span> : null}
      {!preview && best ? (
        <span className={cn(best.passed && "font-medium text-primary")}>
          Best result {best.scorePercent}%{best.passed ? ", passed" : ""}
        </span>
      ) : null}
    </div>
  );

  if (questions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        This quiz has no questions yet.
      </div>
    );
  }

  if (result) {
    const byId = new Map(questions.map((question) => [question.id, question]));
    return (
      <section aria-labelledby="quiz-result-heading" className="space-y-4">
        <div
          className={cn(
            "space-y-2 rounded-xl border p-4",
            result.passed
              ? "border-primary/30 bg-primary/5"
              : "border-amber-500/40 bg-amber-500/10",
          )}
        >
          <h3
            id="quiz-result-heading"
            ref={resultHeadingRef}
            tabIndex={-1}
            className="text-lg font-semibold outline-none"
          >
            {result.passed ? "Passed" : "Not passed yet"}: {result.scorePercent}%
          </h3>
          <p role="status" aria-live="polite" className="text-sm">
            You answered {result.correctCount} of {result.questionCount} question
            {result.questionCount === 1 ? "" : "s"} correctly.{" "}
            {result.passed
              ? "This lesson is complete."
              : `You need ${passPercent}% to pass.${
                  canTryAgain ? "" : " You've used every attempt for this quiz."
                }`}
          </p>
          {summary}
        </div>

        <ol className="space-y-3">
          {result.results.map((item, index) => {
            const question = byId.get(item.questionId);
            if (!question) return null;
            const textOf = (ids: string[]) =>
              question.options
                .filter((option) => ids.includes(option.id))
                .map((option) => option.text)
                .join("; ");
            return (
              <li key={item.questionId} className="space-y-2 rounded-lg border p-4 text-sm">
                <p className="flex items-start gap-2 font-medium">
                  {item.correct ? (
                    <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                  ) : (
                    <XCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
                  )}
                  <span>
                    {index + 1}. {question.prompt}{" "}
                    <span className={item.correct ? "text-primary" : "text-destructive"}>
                      ({item.correct ? "correct" : "not correct"})
                    </span>
                  </span>
                </p>
                <p className="text-muted-foreground">
                  Your answer: {textOf(item.chosenOptionIds) || "no answer"}
                </p>
                {item.correctOptionIds && !item.correct ? (
                  <p>Correct answer: {textOf(item.correctOptionIds)}</p>
                ) : null}
                {item.explanation ? (
                  <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2">
                    {item.explanation}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
        {!result.reveal ? (
          <p className="text-xs text-muted-foreground">
            The correct answers are shown once you pass, or when you have no attempts left.
          </p>
        ) : null}

        {canTryAgain ? (
          <Button
            type="button"
            variant={result.passed ? "outline" : "default"}
            className="min-h-11 w-full md:w-auto"
            onClick={tryAgain}
          >
            {result.passed ? "Take the quiz again" : "Try again"}
          </Button>
        ) : null}
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-labelledby="quiz-form-heading" noValidate>
      <div className="space-y-1">
        <h3
          id="quiz-form-heading"
          ref={formHeadingRef}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          {questions.length} question{questions.length === 1 ? "" : "s"}
        </h3>
        {summary}
      </div>
      {questions.map((question, index) => (
        <fieldset
          key={question.id}
          id={`question-${question.id}`}
          tabIndex={-1}
          className="space-y-2 rounded-lg border p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <legend className="float-left mb-2 w-full font-medium">
            {index + 1}. {question.prompt}
            {question.allowMultiple ? (
              <span className="block text-xs font-normal text-muted-foreground">
                Choose all that apply.
              </span>
            ) : null}
          </legend>
          <div className="clear-both space-y-1">
            {question.options.map((option) => {
              const checked = answers[question.id]?.includes(option.id) ?? false;
              return (
                <label
                  key={option.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm hover:bg-muted/50",
                    checked && "border-primary bg-primary/5",
                  )}
                >
                  <input
                    type={question.allowMultiple ? "checkbox" : "radio"}
                    name={`q-${question.id}`}
                    value={option.id}
                    checked={checked}
                    onChange={(event) => choose(question, option.id, event.target.checked)}
                    className="size-4 shrink-0 accent-primary"
                  />
                  <span>{option.text}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="min-h-11 w-full md:w-auto" disabled={submitting}>
        {submitting ? "Checking…" : "Submit answers"}
      </Button>
    </form>
  );
}
