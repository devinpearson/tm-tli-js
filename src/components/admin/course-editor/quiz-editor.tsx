"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { moveById } from "@/lib/course-editing";
import { MAX_QUIZ_OPTIONS, questionProblem } from "@/lib/quiz";

import { sendJson } from "./api";
import { ConfirmDialog } from "./confirm-dialog";
import { Announcement, Hint, SaveStatus } from "./fields";
import type { QuestionRecord } from "./types";
import { useAutosave } from "./use-autosave";

type DraftOption = { key: string; id?: string; text: string; correct: boolean };
type Draft = {
  prompt: string;
  explanation: string;
  allowMultiple: boolean;
  options: DraftOption[];
};

let keyCounter = 0;
function newKey() {
  keyCounter += 1;
  return `option-${keyCounter}`;
}

function toDraft(question: QuestionRecord): Draft {
  return {
    prompt: question.prompt,
    explanation: question.explanation ?? "",
    allowMultiple: question.allowMultiple,
    options: question.options.map((option) => ({
      key: newKey(),
      id: option.id,
      text: option.text,
      correct: option.correct,
    })),
  };
}

function payload(draft: Draft) {
  return {
    prompt: draft.prompt.trim(),
    explanation: draft.explanation.trim() || null,
    allowMultiple: draft.allowMultiple,
    options: draft.options.map(({ id, text, correct }) => ({ id, text: text.trim(), correct })),
  };
}

/** The questions of a quiz lesson: add, edit, reorder and delete. Each question saves itself. */
export function QuestionsEditor({
  lessonId,
  questions,
  onChange,
}: {
  lessonId: string;
  questions: QuestionRecord[];
  onChange: (update: (questions: QuestionRecord[]) => QuestionRecord[]) => void;
}) {
  const { state, run } = useAutosave();
  const [announcement, setAnnouncement] = useState("");

  async function addQuestion() {
    const result = await run("add", () =>
      sendJson<QuestionRecord>(`/api/admin/lessons/${lessonId}/questions`, "POST"),
    );
    if (!result.ok) return;
    onChange((current) => [...current, result.data]);
    setAnnouncement(`Question ${questions.length + 1} added.`);
  }

  async function move(question: QuestionRecord, direction: "up" | "down") {
    const before = questions;
    const next = moveById(questions, question.id, direction);
    onChange(() => next);
    setAnnouncement(`Moved question to position ${next.indexOf(question) + 1} of ${next.length}.`);
    const result = await run("order", () =>
      sendJson(`/api/admin/lessons/${lessonId}/questions/order`, "PUT", {
        ids: next.map((item) => item.id),
      }),
    );
    if (!result.ok) onChange(() => before);
  }

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-sm font-semibold">Questions ({questions.length})</h5>
        <SaveStatus state={state} />
      </div>
      <Hint>
        Each question is right only when the learner picks exactly its correct options. A question
        saves itself when you leave a field, once it has a question, at least two options and its
        correct answer marked. The correct answers are never sent to learners before they submit.
      </Hint>
      {questions.map((question, index) => (
        <QuestionEditor
          key={question.id}
          question={question}
          index={index}
          count={questions.length}
          onChange={(patch) =>
            onChange((current) =>
              current.map((item) => (item.id === question.id ? { ...item, ...patch } : item)),
            )
          }
          onMove={(direction) => void move(question, direction)}
          onDeleted={() => {
            onChange((current) => current.filter((item) => item.id !== question.id));
            setAnnouncement(`Question ${index + 1} deleted.`);
          }}
        />
      ))}
      <Announcement message={announcement} />
      <Button type="button" variant="outline" className="min-h-11" onClick={addQuestion}>
        Add question
      </Button>
    </div>
  );
}

function QuestionEditor({
  question,
  index,
  count,
  onChange,
  onMove,
  onDeleted,
}: {
  question: QuestionRecord;
  index: number;
  count: number;
  onChange: (patch: Partial<QuestionRecord>) => void;
  onMove: (direction: "up" | "down") => void;
  onDeleted: () => void;
}) {
  const { state, run, fail, clear } = useAutosave();
  const [draft, setDraftState] = useState(() => toDraft(question));
  const savedRef = useRef(JSON.stringify(payload(toDraft(question))));
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const label = `Question ${index + 1}`;

  /** Keeps the draft, and tells the lesson so its "not ready" warning stays current. */
  function setDraft(next: Draft) {
    setDraftState(next);
    onChange({
      prompt: next.prompt,
      explanation: next.explanation || null,
      allowMultiple: next.allowMultiple,
      options: next.options.map((option, sortOrder) => ({
        id: option.id ?? option.key,
        text: option.text,
        correct: option.correct,
        sortOrder,
      })),
    });
  }

  function save(next: Draft = draft) {
    const problem = questionProblem(next);
    if (problem) return fail("question", problem);
    const body = payload(next);
    if (JSON.stringify(body) === savedRef.current) return clear("question");
    const sentKeys = next.options.map((option) => option.key);
    void run("question", () =>
      sendJson<QuestionRecord>(`/api/admin/questions/${question.id}`, "PUT", body),
    ).then((result) => {
      if (!result.ok) return;
      // New options now have ids: remember them, so the next save updates rather than re-adds.
      const ids = new Map(sentKeys.map((key, i) => [key, result.data.options[i]?.id]));
      setDraftState((current) => {
        const updated = {
          ...current,
          options: current.options.map((option) => ({
            ...option,
            id: option.id ?? ids.get(option.key),
          })),
        };
        savedRef.current = JSON.stringify({
          ...body,
          options: body.options.map((option, i) => ({
            ...option,
            id: option.id ?? result.data.options[i]?.id,
          })),
        });
        return updated;
      });
    });
  }

  /** A change that saves straight away (ticks, adding and removing options). */
  function change(next: Draft) {
    setDraft(next);
    save(next);
  }

  function setOption(key: string, patch: Partial<DraftOption>) {
    return {
      ...draft,
      options: draft.options.map((option) =>
        option.key === key ? { ...option, ...patch } : option,
      ),
    };
  }

  function markCorrect(key: string, correct: boolean) {
    if (draft.allowMultiple) return change(setOption(key, { correct }));
    // One right answer: choosing it un-marks the others.
    change({
      ...draft,
      options: draft.options.map((option) => ({ ...option, correct: option.key === key })),
    });
  }

  const problem = questionProblem(draft);

  return (
    <div className="space-y-3 rounded-lg border bg-background p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <SaveStatus state={state} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${question.id}-prompt`}>{label}: the question</Label>
        <Textarea
          id={`${question.id}-prompt`}
          value={draft.prompt}
          rows={2}
          onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
          onBlur={() => save()}
        />
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <Checkbox
          checked={draft.allowMultiple}
          onCheckedChange={(value) => change({ ...draft, allowMultiple: value === true })}
        />
        Several answers can be right (learners tick all that apply)
      </label>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">
          Options: mark {draft.allowMultiple ? "every correct one" : "the correct one"}
        </legend>
        {draft.options.map((option, optionIndex) => (
          <div key={option.key} className="flex flex-wrap items-center gap-2">
            <label className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
              <input
                type={draft.allowMultiple ? "checkbox" : "radio"}
                name={`${question.id}-correct`}
                checked={option.correct}
                onChange={(event) => markCorrect(option.key, event.target.checked)}
                className="size-4 accent-primary"
                aria-label={`Option ${optionIndex + 1} is correct`}
              />
              Correct
            </label>
            <Input
              aria-label={`${label}, option ${optionIndex + 1}`}
              value={option.text}
              placeholder={`Option ${optionIndex + 1}`}
              className="min-w-0 flex-1"
              onChange={(event) => setDraft(setOption(option.key, { text: event.target.value }))}
              onBlur={() => save()}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              disabled={draft.options.length <= 2}
              aria-label={`Remove option ${optionIndex + 1}`}
              onClick={() =>
                change({
                  ...draft,
                  options: draft.options.filter((entry) => entry.key !== option.key),
                })
              }
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={draft.options.length >= MAX_QUIZ_OPTIONS}
          onClick={() =>
            // Not saved until it has text: an empty option can't be saved.
            setDraft({
              ...draft,
              options: [...draft.options, { key: newKey(), text: "", correct: false }],
            })
          }
        >
          Add option
        </Button>
      </fieldset>
      <div className="space-y-1">
        <Label htmlFor={`${question.id}-explanation`}>Explanation (optional)</Label>
        <Textarea
          id={`${question.id}-explanation`}
          value={draft.explanation}
          rows={2}
          placeholder="e.g. where the rule comes from, or why it matters"
          aria-describedby={`${question.id}-explanation-hint`}
          onChange={(event) => setDraft({ ...draft, explanation: event.target.value })}
          onBlur={() => save()}
        />
        <p id={`${question.id}-explanation-hint`} className="text-xs text-muted-foreground">
          Learners see this after every attempt, including ones they fail, while the correct options
          stay hidden until they pass. Explain the idea without naming the right option, or it gives
          the answer away.
        </p>
      </div>
      {problem ? <p className="text-xs text-destructive">Not saved yet: {problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={index === 0}
          onClick={() => onMove("up")}
        >
          Move up
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={index === count - 1}
          onClick={() => onMove("down")}
        >
          Move down
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="min-h-11"
          onClick={() => setConfirmingDelete(true)}
        >
          Delete question
        </Button>
      </div>
      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete ${label.toLowerCase()}?`}
        confirmLabel="Delete question"
        busyLabel="Deleting…"
        onConfirm={async () => {
          const result = await sendJson(`/api/admin/questions/${question.id}`, "DELETE");
          if (!result.ok) return result.error;
          onDeleted();
          return null;
        }}
      >
        <p>Learners' earlier attempts keep their scores. This can't be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
