"use client";

import { LessonMediaType } from "@prisma/client";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MEDIA_SOURCES, parseVimeoId, parseYouTubeId } from "@/lib/lesson-media";

import { sendJson } from "./api";
import { detectDuration } from "./detect-duration";
import { DurationField, type DurationSource } from "./duration-field";
import { Hint, MediaTypeOptions, SELECT_CLASS } from "./fields";
import type { LessonRecord, ModuleRecord } from "./types";

function emptyLesson(moduleId: string) {
  return {
    moduleId,
    title: "",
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
    if (!video) return setError(`Enter the ${source.inputLabel.toLowerCase()}.`);

    setAdding(true);
    const result = await sendJson<LessonRecord>(`/api/admin/modules/${moduleId}/lessons`, "POST", {
      ...draft,
      moduleId,
    });
    setAdding(false);
    if (!result.ok) return setError(result.error);
    onAdded(moduleId, result.data);
    setDraft(emptyLesson(moduleId));
    setDurationSource({ kind: "saved" });
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h4 className="font-medium">Add lesson</h4>
      <Hint>
        Choose the module, give the lesson a title, pick where the video is hosted and paste its
        link: the duration is read from the video when it can be. New lessons are required and go to
        the end of the module; drag them, or use Move up and Move down, to reorder them.
      </Hint>
      <div className="grid gap-3 md:grid-cols-2">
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
        <Input
          aria-label="Lesson title"
          placeholder="Lesson title"
          value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
        />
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
        <div className="space-y-1">
          <Input
            aria-label={source.inputLabel}
            placeholder={source.placeholder}
            value={draft[source.field]}
            onChange={(event) => setDraft({ ...draft, [source.field]: event.target.value })}
            onBlur={() => void readDuration(draft.mediaType, video)}
          />
          <Hint>{source.hint}</Hint>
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
        <Input
          aria-label="Lesson link URL"
          placeholder="Link (optional), e.g. /files/agenda.pdf"
          value={draft.resourceUrl}
          onChange={(event) => setDraft({ ...draft, resourceUrl: event.target.value })}
        />
        <Input
          aria-label="Lesson link label"
          placeholder="Link label (e.g. Open the agenda template)"
          value={draft.resourceLabel}
          onChange={(event) => setDraft({ ...draft, resourceLabel: event.target.value })}
        />
      </div>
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
