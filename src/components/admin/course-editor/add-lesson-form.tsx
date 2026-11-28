"use client";

import { LessonMediaType, LessonType } from "@prisma/client";
import { useState } from "react";

import { UploadField } from "@/components/admin/upload-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MEDIA_SOURCES, parseVimeoId, parseYouTubeId } from "@/lib/lesson-media";

import { sendJson } from "./api";
import { detectDuration } from "./detect-duration";
import { DurationField, type DurationSource } from "./duration-field";
import {
  Hint,
  LESSON_LINK_HINT,
  LessonTypeOptions,
  MediaTypeOptions,
  mediaHint,
  SELECT_CLASS,
} from "./fields";
import { MarkdownField } from "./markdown-field";
import type { LessonRecord, ModuleRecord, QuestionRecord } from "./types";

function emptyLesson(moduleId: string) {
  return {
    moduleId,
    title: "",
    type: LessonType.VIDEO as LessonType,
    body: "",
    passPercent: "80",
    maxAttempts: "",
    mediaType: LessonMediaType.VIMEO as LessonMediaType,
    vimeoId: "",
    youtubeId: "",
    videoUrl: "",
    durationSeconds: 0,
    required: true,
    resourceUrl: "",
    resourceLabel: "",
  };
}

/** The video reference in a form the server would refuse, explained; null when it looks fine. */
function videoProblem(mediaType: LessonMediaType, value: string): string | null {
  if (mediaType === "VIMEO" && !parseVimeoId(value)) return "That isn't a Vimeo video link or ID.";
  if (mediaType === "YOUTUBE" && !parseYouTubeId(value)) {
    return "That isn't a YouTube video link or ID.";
  }
  return null;
}

/** Adds a lesson at the end of the chosen module, reading the video's length when it can. */
export function AddLessonForm({
  modules,
  onAdded,
}: {
  modules: ModuleRecord[];
  onAdded: (moduleId: string, lesson: LessonRecord) => void;
}) {
  const [draft, setDraft] = useState(() => emptyLesson(modules[0]?.id ?? ""));
  const [durationSource, setDurationSource] = useState<DurationSource>({ kind: "saved" });
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const source = MEDIA_SOURCES[draft.mediaType];
  const video = draft[source.field].trim();
  // The chosen module may have been deleted: fall back to the first one.
  const moduleId = modules.some((item) => item.id === draft.moduleId)
    ? draft.moduleId
    : (modules[0]?.id ?? "");

  async function readDuration(mediaType: LessonMediaType, value: string) {
    if (!value) return;
    const problem = videoProblem(mediaType, value);
    if (problem) return setDurationSource({ kind: "failed", message: problem });
    setDurationSource({ kind: "detecting" });
    const result = await detectDuration(mediaType, value);
    if (!result.ok) return setDurationSource({ kind: "failed", message: result.error });
    setDraft((current) =>
      current.mediaType === mediaType && current[MEDIA_SOURCES[mediaType].field].trim() === value
        ? { ...current, durationSeconds: result.seconds }
        : current,
    );
    setDurationSource({ kind: "detected", seconds: result.seconds });
  }

  async function addLesson() {
    setError(null);
    if (!moduleId) return setError("Choose a module for the lesson.");
    if (!draft.title.trim()) return setError("Give the lesson a title.");
    let body: Record<string, unknown>;
    if (draft.type === LessonType.VIDEO) {
      if (!video) return setError(`Enter the ${source.inputLabel.toLowerCase()}.`);
      const { body: _body, passPercent: _pass, maxAttempts: _attempts, ...videoFields } = draft;
      body = videoFields;
    } else {
      if (draft.type === LessonType.READING && !draft.body.trim()) {
        return setError("Write the reading's text.");
      }
      const passPercent = Number(draft.passPercent.trim());
      if (!/^\d+$/.test(draft.passPercent.trim()) || passPercent < 1 || passPercent > 100) {
        return setError("Enter the pass mark as a whole percent from 1 to 100.");
      }
      const attempts = draft.maxAttempts.trim();
      if (attempts && (!/^\d+$/.test(attempts) || Number(attempts) < 1 || Number(attempts) > 100)) {
        return setError("Enter the attempts allowed (1 to 100), or leave it empty for unlimited.");
      }
      body = {
        title: draft.title,
        type: draft.type,
        body: draft.body,
        required: draft.required,
        resourceUrl: draft.resourceUrl,
        resourceLabel: draft.resourceLabel,
        ...(draft.type === LessonType.QUIZ
          ? { passPercent, maxAttempts: attempts ? Number(attempts) : null }
          : {}),
      };
    }

    setAdding(true);
    const result = await sendJson<LessonRecord>(`/api/admin/modules/${moduleId}/lessons`, "POST", {
      ...body,
      moduleId,
    });
    if (!result.ok) {
      setAdding(false);
      return setError(result.error);
    }
    let lesson = result.data;
    if (lesson.type === LessonType.QUIZ) {
      // Start the quiz with one question to edit.
      const question = await sendJson<QuestionRecord>(
        `/api/admin/lessons/${lesson.id}/questions`,
        "POST",
      );
      if (question.ok) lesson = { ...lesson, questions: [question.data] };
    }
    setAdding(false);
    onAdded(moduleId, { ...lesson, questions: lesson.questions ?? [] });
    setDraft({ ...emptyLesson(moduleId), type: draft.type });
    setDurationSource({ kind: "saved" });
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h4 className="font-medium">Add lesson</h4>
      <Hint>
        Choose the module, the kind of lesson and its title. A video: pick where it's hosted and
        paste its link (the duration is read from the video when it can be); captions and a
        transcript can be added once it's added. A reading: write its text in Markdown. A quiz: set
        the pass mark and attempts, then write the questions in the lesson once it's added. New
        lessons are required and go to the end of the module; drag them, or use Move up and Move
        down, to reorder them.
      </Hint>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          {/* Visible as well as aria-label (backlog 9.7). */}
          <span aria-hidden="true" className="block text-xs font-medium">
            Module
          </span>
          <select
            aria-label="Module"
            className={SELECT_CLASS}
            value={moduleId}
            onChange={(event) => setDraft({ ...draft, moduleId: event.target.value })}
          >
            {modules.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <span aria-hidden="true" className="block text-xs font-medium">
            Title
          </span>
          <Input
            aria-label="Lesson title"
            placeholder="Lesson title"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <span aria-hidden="true" className="block text-xs font-medium">
            Lesson type
          </span>
          <select
            aria-label="Lesson type"
            className={SELECT_CLASS}
            value={draft.type}
            onChange={(event) => setDraft({ ...draft, type: event.target.value as LessonType })}
          >
            <LessonTypeOptions />
          </select>
        </div>
        {draft.type === LessonType.VIDEO ? (
          <>
            <div className="space-y-1">
              <span aria-hidden="true" className="block text-xs font-medium">
                Video from
              </span>
              <select
                aria-label="Video source"
                className={SELECT_CLASS}
                value={draft.mediaType}
                onChange={(event) => {
                  const mediaType = event.target.value as LessonMediaType;
                  setDraft({ ...draft, mediaType });
                  setDurationSource({ kind: "saved" });
                  void readDuration(mediaType, draft[MEDIA_SOURCES[mediaType].field].trim());
                }}
              >
                <MediaTypeOptions />
              </select>
            </div>
            <div className="space-y-1">
              {source.field === "videoUrl" ? (
                <UploadField
                  purpose="video"
                  label="Upload an MP4 video for the new lesson"
                  onUploaded={(file) => {
                    setDraft((current) => ({ ...current, videoUrl: file.url }));
                    void readDuration(LessonMediaType.LOCAL, file.url);
                  }}
                >
                  <Input
                    aria-label={source.inputLabel}
                    placeholder={source.placeholder}
                    value={draft[source.field]}
                    onChange={(event) => setDraft({ ...draft, [source.field]: event.target.value })}
                    onBlur={() => void readDuration(draft.mediaType, video)}
                  />
                </UploadField>
              ) : (
                <Input
                  aria-label={source.inputLabel}
                  placeholder={source.placeholder}
                  value={draft[source.field]}
                  onChange={(event) => setDraft({ ...draft, [source.field]: event.target.value })}
                  onBlur={() => void readDuration(draft.mediaType, video)}
                />
              )}
              <Hint>{mediaHint(draft.mediaType)}</Hint>
            </div>
            <div className="md:col-span-2">
              <DurationField
                seconds={draft.durationSeconds}
                source={durationSource}
                showHint
                canDetect={Boolean(video)}
                onDetect={() => void readDuration(draft.mediaType, video)}
                onCommit={(durationSeconds) => {
                  setDraft((current) => ({ ...current, durationSeconds }));
                  setDurationSource((current) => ({
                    kind: "typed",
                    detected: current.kind === "detected" ? current.seconds : undefined,
                  }));
                }}
              />
            </div>
          </>
        ) : draft.type === LessonType.READING ? (
          <div className="md:col-span-2">
            <MarkdownField
              label="Reading text"
              value={draft.body}
              showReadingTime
              placeholder="Write the reading in Markdown…"
              onChange={(body) => setDraft((current) => ({ ...current, body }))}
            />
          </div>
        ) : (
          <>
            <div className="md:col-span-2">
              <MarkdownField
                label="Introduction (optional)"
                value={draft.body}
                minRows={3}
                placeholder="Shown above the questions, e.g. what the quiz covers"
                onChange={(body) => setDraft((current) => ({ ...current, body }))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-lesson-pass">Pass mark (%)</Label>
              <Input
                id="new-lesson-pass"
                inputMode="numeric"
                value={draft.passPercent}
                onChange={(event) => setDraft({ ...draft, passPercent: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-lesson-attempts">Attempts allowed</Label>
              <Input
                id="new-lesson-attempts"
                inputMode="numeric"
                placeholder="Unlimited"
                value={draft.maxAttempts}
                onChange={(event) => setDraft({ ...draft, maxAttempts: event.target.value })}
              />
            </div>
          </>
        )}
        <UploadField
          purpose="file"
          label="Upload a file for the new lesson's link"
          onUploaded={(file) => setDraft((current) => ({ ...current, resourceUrl: file.url }))}
        >
          <Input
            aria-label="Lesson link URL"
            placeholder="Link (optional): upload a file or paste a link"
            value={draft.resourceUrl}
            onChange={(event) => setDraft({ ...draft, resourceUrl: event.target.value })}
          />
        </UploadField>
        <Input
          aria-label="Lesson link label"
          placeholder="Link label (e.g. Open the agenda template)"
          value={draft.resourceLabel}
          onChange={(event) => setDraft({ ...draft, resourceLabel: event.target.value })}
        />
      </div>
      <Hint>{LESSON_LINK_HINT}</Hint>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="button"
        className="min-h-11 w-full md:w-auto"
        disabled={adding}
        onClick={addLesson}
      >
        {adding ? "Adding…" : "Add lesson"}
      </Button>
    </div>
  );
}
