"use client";

import type { LessonMediaType } from "@prisma/client";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { lessonDeleteImpact } from "@/lib/course-editing";
import { MEDIA_SOURCES, type MediaField, mediaValue } from "@/lib/lesson-media";
import { cn } from "@/lib/utils";

import { sendJson } from "./api";
import { ConfirmDialog } from "./confirm-dialog";
import { detectDuration } from "./detect-duration";
import { DurationField, type DurationSource } from "./duration-field";
import { DragHandle, Hint, MediaTypeOptions, SaveStatus, SELECT_CLASS } from "./fields";
import type { LessonRecord } from "./types";
import { useAutosave } from "./use-autosave";

const MEDIA_FIELDS: MediaField[] = ["vimeoId", "youtubeId", "videoUrl"];

type TextField = "title" | "resourceUrl" | "resourceLabel";

/** One lesson in a module card. Every field saves by itself, like the rest of the editor. */
export function LessonRow({
  lesson,
  index,
  count,
  learners,
  onChange,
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
  onChange: (patch: Partial<LessonRecord>) => void;
  onMove: (direction: "up" | "down") => void;
  onDeleted: () => void;
  dragItemProps: React.HTMLAttributes<HTMLDivElement>;
  dragHandleProps: React.ButtonHTMLAttributes<HTMLButtonElement>;
  dragClass: string;
}) {
  const { state, run, clear } = useAutosave();
  const savedRef = useRef(lesson);
  const [durationSource, setDurationSource] = useState<DurationSource>({ kind: "saved" });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const source = MEDIA_SOURCES[lesson.mediaType];
  const video = mediaValue(lesson);

  async function save(key: string, data: Partial<LessonRecord>) {
    const result = await run(key, () =>
      sendJson<LessonRecord>(`/api/admin/lessons/${lesson.id}`, "PATCH", data),
    );
    if (!result.ok) return null;
    savedRef.current = { ...savedRef.current, ...result.data };
    return result.data;
  }

  function saveText(field: TextField) {
    const value = (lesson[field] ?? "").trim();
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

  async function saveMedia() {
    const field = source.field;
    const value = lesson[field]?.trim() ?? "";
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
            Lesson {index + 1}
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

        <select
          aria-label="Video source"
          className={SELECT_CLASS}
          value={lesson.mediaType}
          onChange={(event) => changeMediaType(event.target.value as LessonMediaType)}
        >
          <MediaTypeOptions />
        </select>

        <Input
          aria-label={source.inputLabel}
          value={video}
          placeholder={source.placeholder}
          onChange={(event) => onChange({ [source.field]: event.target.value })}
          onBlur={() => void saveMedia()}
          onKeyDown={leaveOnEnter}
        />

        <label className="flex min-h-11 items-center gap-3 text-sm">
          <Checkbox
            checked={lesson.required}
            onCheckedChange={(value) => toggleRequired(value === true)}
          />
          Required lesson
        </label>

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

        <Input
          aria-label="Lesson link URL"
          value={lesson.resourceUrl ?? ""}
          placeholder="Link (optional), e.g. /files/agenda.pdf"
          onChange={(event) => onChange({ resourceUrl: event.target.value })}
          onBlur={() => saveText("resourceUrl")}
          onKeyDown={leaveOnEnter}
        />
        <Input
          aria-label="Lesson link label"
          value={lesson.resourceLabel ?? ""}
          placeholder="Link label (e.g. Open the agenda template)"
          onChange={(event) => onChange({ resourceLabel: event.target.value })}
          onBlur={() => saveText("resourceLabel")}
          onKeyDown={leaveOnEnter}
        />
      </div>

      {lesson.durationSeconds <= 0 ? (
        <p className="text-xs text-destructive">
          Set the duration: without it learners can't complete this lesson.
        </p>
      ) : null}
      {!video ? (
        <p className="text-xs text-destructive">
          Add the {source.inputLabel.toLowerCase()}: learners will see no video.
        </p>
      ) : null}
      <Hint>{source.hint}</Hint>
      <Hint>
        Optional link: a download or page for this lesson, shown as a button under the video. Use a
        path on this site (/files/name.pdf, from public/files/) or an https:// link. Without a label
        the button says "Open resource".
      </Hint>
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
