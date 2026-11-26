"use client";

import type { LessonMediaType, LessonType } from "@prisma/client";
import { useRef, useState } from "react";
import { UploadField } from "@/components/admin/upload-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lessonDeleteImpact } from "@/lib/course-editing";
import { type LearnerImpact, requirementImpactMessage } from "@/lib/course-impact";
import { lessonTypeLabel } from "@/lib/courses";
import { MEDIA_SOURCES, type MediaField, mediaValue } from "@/lib/lesson-media";
import { lessonSetupProblem } from "@/lib/lesson-setup";
import { cn } from "@/lib/utils";

import { sendJson } from "./api";
import { ConfirmDialog } from "./confirm-dialog";
import { detectDuration } from "./detect-duration";
import { DurationField, type DurationSource } from "./duration-field";
import {
  DragHandle,
  Hint,
  LESSON_LINK_HINT,
  LessonTypeOptions,
  MediaTypeOptions,
  mediaHint,
  SaveStatus,
  SELECT_CLASS,
} from "./fields";
import { ImpactNotice } from "./impact-notice";
import { MarkdownField } from "./markdown-field";
import { QuestionsEditor } from "./quiz-editor";
import type { LessonRecord, QuestionRecord } from "./types";
import { useAutosave } from "./use-autosave";

const MEDIA_FIELDS: MediaField[] = ["vimeoId", "youtubeId", "videoUrl"];

type TextField = "title" | "resourceUrl" | "resourceLabel" | "body" | "captionsUrl" | "transcript";

/** Under a video lesson's captions field: what this site's player shows, and the hosted ones. */
export function captionsHint(mediaType: LessonMediaType): string {
  return mediaType === "LOCAL"
    ? "Captions (optional): upload a WebVTT (.vtt) file, up to 1 MB, or enter its path on this site. They're on by default in the player, and learners can turn them off with the CC button."
    : "Vimeo and YouTube show their own captions: add them to the video on Vimeo or YouTube, and learners turn them on with the CC button in the player.";
}

export const TRANSCRIPT_HINT =
  "Optional transcript: what's said in the video, in Markdown. Learners can open it under the player, so they can read along or read instead of listening.";

/** One lesson in a module card. Every field saves by itself, like the rest of the editor. */
export function LessonRow({
  lesson,
  index,
  count,
  learners,
  learnerImpact,
  onChange,
  onQuestionsChange,
  onMove,
  onDeleted,
  dragItemProps,
  dragHandleProps,
  dragClass,
}: {
  lesson: LessonRecord;
  index: number;
  count: number;
  /** Learners with progress on this lesson. */
  learners: number;
  /** Who a stricter rule affects (learners who started or completed the course). */
  learnerImpact: LearnerImpact | null;
  onChange: (patch: Partial<LessonRecord>) => void;
  onQuestionsChange: (update: (questions: QuestionRecord[]) => QuestionRecord[]) => void;
  onMove: (direction: "up" | "down") => void;
  onDeleted: () => void;
  dragItemProps: React.HTMLAttributes<HTMLDivElement>;
  dragHandleProps: React.ButtonHTMLAttributes<HTMLButtonElement>;
  dragClass: string;
}) {
  const { state, run, fail, clear } = useAutosave();
  const savedRef = useRef(lesson);
  const [durationSource, setDurationSource] = useState<DurationSource>({ kind: "saved" });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const source = MEDIA_SOURCES[lesson.mediaType];
  const video = mediaValue(lesson);
  const [passInput, setPassInput] = useState(String(lesson.passPercent));
  const [attemptsInput, setAttemptsInput] = useState(
    lesson.maxAttempts === null ? "" : String(lesson.maxAttempts),
  );
  const setupProblem = lessonSetupProblem(lesson);

  async function save(key: string, data: Partial<LessonRecord>) {
    const result = await run(key, () =>
      sendJson<LessonRecord>(`/api/admin/lessons/${lesson.id}`, "PATCH", data),
    );
    if (!result.ok) return null;
    savedRef.current = { ...savedRef.current, ...result.data };
    return result.data;
  }

  /** Saves a text field; `typed` is a value set this moment (an upload), not yet in `lesson`. */
  function saveText(field: TextField, typed?: string) {
    const value = (typed ?? lesson[field] ?? "").trim();
    if (value === (savedRef.current[field] ?? "")) return clear(field);
    void save(field, { [field]: value }).then((saved) => {
      // The server tidies what it keeps (blank links become empty): show that.
      if (saved) onChange({ [field]: saved[field] });
    });
  }

  async function readDuration(mediaType: LessonMediaType, value: string, current: number) {
    setDurationSource({ kind: "detecting" });
    const result = await detectDuration(mediaType, value);
    if (!result.ok) {
      setDurationSource({ kind: "failed", message: result.error });
      return;
    }
    if (result.seconds !== current) {
      onChange({ durationSeconds: result.seconds });
      await save("duration", { durationSeconds: result.seconds });
    }
    setDurationSource({
      kind: "detected",
      seconds: result.seconds,
      previous: current > 0 && current !== result.seconds ? current : undefined,
    });
  }

  /** Saves the video; `typed` is a value set this moment (an upload), not yet in `lesson`. */
  async function saveMedia(typed?: string) {
    const field = source.field;
    const value = (typed ?? lesson[field])?.trim() ?? "";
    if (!value) return;
    const saved = savedRef.current;
    if (saved.mediaType === lesson.mediaType && saved[field] === value) return clear("media");
    // Clear the other sources so a lesson only ever has one video.
    const others = Object.fromEntries(
      MEDIA_FIELDS.filter((other) => other !== field).map((other) => [other, null]),
    );
    const result = await save("media", { mediaType: lesson.mediaType, [field]: value, ...others });
    if (!result) return;
    // The server tidies video references (a pasted link becomes its ID): show what it kept.
    onChange({
      mediaType: result.mediaType,
      vimeoId: result.vimeoId,
      youtubeId: result.youtubeId,
      videoUrl: result.videoUrl,
    });
    // A new video has a new length.
    await readDuration(result.mediaType, mediaValue(result), lesson.durationSeconds);
  }

  function changeMediaType(mediaType: LessonMediaType) {
    const switched = { ...lesson, mediaType };
    onChange({ mediaType });
    // Save now only if this source already has a video; otherwise it's saved together with the
    // link the admin enters next.
    if (mediaValue(switched)) {
      const field = MEDIA_SOURCES[mediaType].field;
      void save("media", { mediaType, [field]: switched[field] });
    }
  }

  function commitDuration(durationSeconds: number) {
    onChange({ durationSeconds });
    setDurationSource((current) => ({
      kind: "typed",
      detected:
        current.kind === "detected"
          ? current.seconds
          : current.kind === "typed"
            ? current.detected
            : undefined,
    }));
    void save("duration", { durationSeconds });
  }

  function toggleRequired(required: boolean) {
    onChange({ required });
    void save("required", { required }).then((saved) => {
      if (!saved) onChange({ required: savedRef.current.required });
    });
  }

  function changeType(type: LessonType) {
    const previous = lesson.type;
    onChange({ type });
    void save("type", { type }).then((saved) => {
      if (!saved) onChange({ type: previous });
    });
  }

  function savePassPercent() {
    const value = Number(passInput.trim());
    if (!/^\d+$/.test(passInput.trim()) || value < 1 || value > 100) {
      return fail("passPercent", "Enter the pass mark as a whole percent from 1 to 100.");
    }
    if (value === savedRef.current.passPercent) return clear("passPercent");
    onChange({ passPercent: value });
    void save("passPercent", { passPercent: value });
  }

  function saveMaxAttempts() {
    const typed = attemptsInput.trim();
    const value = typed === "" ? null : Number(typed);
    if (value !== null && (!/^\d+$/.test(typed) || value < 1 || value > 100)) {
      return fail(
        "maxAttempts",
        "Enter the number of attempts allowed (1 to 100), or leave it empty for unlimited.",
      );
    }
    if (value === savedRef.current.maxAttempts) return clear("maxAttempts");
    onChange({ maxAttempts: value });
    void save("maxAttempts", { maxAttempts: value });
  }

  const passRaised =
    lesson.type === "QUIZ" && Number(passInput) > savedRef.current.passPercent && learnerImpact
      ? requirementImpactMessage(learnerImpact)
      : null;

  const leaveOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
  };

  return (
    <div
      {...dragItemProps}
      className={cn("space-y-3 rounded-lg border bg-background p-4 transition-shadow", dragClass)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <DragHandle
            label={`Move lesson "${lesson.title || "untitled"}" (position ${index + 1} of ${count})`}
            {...dragHandleProps}
          />
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Lesson {index + 1} · {lessonTypeLabel(lesson.type)}
          </p>
        </div>
        <SaveStatus state={state} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Input
          aria-label="Lesson title"
          value={lesson.title}
          placeholder="Lesson title"
          onChange={(event) => onChange({ title: event.target.value })}
          onBlur={() => saveText("title")}
          onKeyDown={leaveOnEnter}
        />

        <div className="space-y-1">
          <select
            aria-label="Lesson type"
            className={SELECT_CLASS}
            value={lesson.type}
            disabled={learners > 0}
            onChange={(event) => changeType(event.target.value as LessonType)}
          >
            <LessonTypeOptions />
          </select>
          {learners > 0 ? (
            <Hint>
              Learners have started this lesson, so its type can't change. Add a new lesson instead.
            </Hint>
          ) : null}
        </div>

        <label className="flex min-h-11 items-center gap-3 text-sm">
          <Checkbox
            checked={lesson.required}
            onCheckedChange={(value) => toggleRequired(value === true)}
          />
          Required lesson
        </label>

        {lesson.type === "VIDEO" ? (
          <>
            <select
              aria-label="Video source"
              className={SELECT_CLASS}
              value={lesson.mediaType}
              onChange={(event) => changeMediaType(event.target.value as LessonMediaType)}
            >
              <MediaTypeOptions />
            </select>

            {source.field === "videoUrl" ? (
              <UploadField
                purpose="video"
                label="Upload an MP4 video for this lesson"
                onUploaded={(file) => {
                  onChange({ videoUrl: file.url });
                  void saveMedia(file.url);
                }}
              >
                <Input
                  aria-label={source.inputLabel}
                  value={video}
                  placeholder={source.placeholder}
                  onChange={(event) => onChange({ [source.field]: event.target.value })}
                  onBlur={() => void saveMedia()}
                  onKeyDown={leaveOnEnter}
                />
              </UploadField>
            ) : (
              <Input
                aria-label={source.inputLabel}
                value={video}
                placeholder={source.placeholder}
                onChange={(event) => onChange({ [source.field]: event.target.value })}
                onBlur={() => void saveMedia()}
                onKeyDown={leaveOnEnter}
              />
            )}

            <div className="md:col-span-2">
              <DurationField
                seconds={lesson.durationSeconds}
                source={durationSource}
                onCommit={commitDuration}
                canDetect={Boolean(video.trim())}
                onDetect={() =>
                  void readDuration(lesson.mediaType, video.trim(), lesson.durationSeconds)
                }
              />
            </div>

            <div className="space-y-1 md:col-span-2">
              {lesson.mediaType === "LOCAL" ? (
                <UploadField
                  purpose="captions"
                  label="Upload a WebVTT captions file for this lesson"
                  onUploaded={(file) => {
                    onChange({ captionsUrl: file.url });
                    saveText("captionsUrl", file.url);
                  }}
                >
                  <Input
                    aria-label="Captions file URL (WebVTT)"
                    value={lesson.captionsUrl ?? ""}
                    placeholder="Captions (optional): upload a .vtt file"
                    onChange={(event) => onChange({ captionsUrl: event.target.value })}
                    onBlur={() => saveText("captionsUrl")}
                    onKeyDown={leaveOnEnter}
                  />
                </UploadField>
              ) : null}
              <Hint>{captionsHint(lesson.mediaType)}</Hint>
            </div>

            <div className="space-y-1 md:col-span-2">
              <MarkdownField
                label="Transcript (optional)"
                value={lesson.transcript ?? ""}
                placeholder="What's said in the video, in Markdown…"
                minRows={4}
                onChange={(transcript) => onChange({ transcript })}
                onBlur={() => saveText("transcript")}
              />
              <Hint>{TRANSCRIPT_HINT}</Hint>
            </div>
          </>
        ) : lesson.type === "READING" ? (
          <div className="md:col-span-2">
            <MarkdownField
              label="Reading text"
              value={lesson.body ?? ""}
              showReadingTime
              placeholder="Write the reading in Markdown…"
              minRows={12}
              onChange={(body) => onChange({ body })}
              onBlur={() => saveText("body")}
            />
          </div>
        ) : (
          <div className="space-y-3 md:col-span-2">
            <MarkdownField
              label="Introduction (optional)"
              value={lesson.body ?? ""}
              placeholder="Shown above the questions, e.g. what the quiz covers"
              minRows={3}
              onChange={(body) => onChange({ body })}
              onBlur={() => saveText("body")}
            />
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`${lesson.id}-pass`}>Pass mark (%)</Label>
                <Input
                  id={`${lesson.id}-pass`}
                  inputMode="numeric"
                  value={passInput}
                  onChange={(event) => setPassInput(event.target.value)}
                  onBlur={savePassPercent}
                  onKeyDown={leaveOnEnter}
                />
                <Hint>The score needed to pass and complete the lesson.</Hint>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${lesson.id}-attempts`}>Attempts allowed</Label>
                <Input
                  id={`${lesson.id}-attempts`}
                  inputMode="numeric"
                  value={attemptsInput}
                  placeholder="Unlimited"
                  onChange={(event) => setAttemptsInput(event.target.value)}
                  onBlur={saveMaxAttempts}
                  onKeyDown={leaveOnEnter}
                />
                <Hint>
                  Leave empty for unlimited attempts, so learners can keep trying. Correct answers
                  are shown once they pass or run out of attempts.
                </Hint>
              </div>
            </div>
            <ImpactNotice
              message={
                passRaised
                  ? `${passRaised} Learners who already passed this quiz stay passed.`
                  : null
              }
            />
            <QuestionsEditor
              lessonId={lesson.id}
              questions={lesson.questions}
              onChange={onQuestionsChange}
            />
          </div>
        )}

        <UploadField
          purpose="file"
          label="Upload a file for this lesson's link"
          onUploaded={(file) => {
            onChange({ resourceUrl: file.url });
            saveText("resourceUrl", file.url);
          }}
        >
          <Input
            aria-label="Lesson link URL"
            value={lesson.resourceUrl ?? ""}
            placeholder="Link (optional): upload a file or paste a link"
            onChange={(event) => onChange({ resourceUrl: event.target.value })}
            onBlur={() => saveText("resourceUrl")}
            onKeyDown={leaveOnEnter}
          />
        </UploadField>
        <Input
          aria-label="Lesson link label"
          value={lesson.resourceLabel ?? ""}
          placeholder="Link label (e.g. Open the agenda template)"
          onChange={(event) => onChange({ resourceLabel: event.target.value })}
          onBlur={() => saveText("resourceLabel")}
          onKeyDown={leaveOnEnter}
        />
      </div>

      {setupProblem ? <p className="text-xs text-destructive">{setupProblem}</p> : null}
      {lesson.type === "VIDEO" ? <Hint>{mediaHint(lesson.mediaType)}</Hint> : null}
      <Hint>{LESSON_LINK_HINT}</Hint>
      <Hint>Optional lessons don't count towards completion or the course percentage.</Hint>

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
          Delete
        </Button>
      </div>

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete lesson "${lesson.title || "untitled"}"?`}
        confirmLabel="Delete lesson"
        busyLabel="Deleting…"
        onConfirm={async () => {
          const result = await sendJson(`/api/admin/lessons/${lesson.id}`, "DELETE");
          if (!result.ok) return result.error;
          onDeleted();
          return null;
        }}
      >
        <p>{lessonDeleteImpact({ learners })} This can't be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
