"use client";

import { useRef, useState } from "react";

import { UploadField } from "@/components/admin/upload-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { applyOrder, moduleDeleteImpact, moveById, moveIndex } from "@/lib/course-editing";
import type { LearnerImpact } from "@/lib/course-impact";
import { cn } from "@/lib/utils";

import { sendJson } from "./api";
import { ConfirmDialog } from "./confirm-dialog";
import { Announcement, DragHandle, Hint, MODULE_DOWNLOAD_HINT, SaveStatus } from "./fields";
import { LessonRow } from "./lesson-row";
import type { LessonRecord, ModuleRecord } from "./types";
import { useAutosave } from "./use-autosave";
import { useDragReorder } from "./use-drag-reorder";

type TextField = "title" | "description" | "resourceUrl" | "resourceLabel";

/** One module: its own fields, and its lessons in order. Everything saves by itself. */
export function ModuleCard({
  module,
  index,
  count,
  learners,
  learnersByLesson,
  learnerImpact,
  onChange,
  onLessonsChange,
  onMove,
  onDeleted,
  dragItemProps,
  dragHandleProps,
  dragClass,
}: {
  module: ModuleRecord;
  index: number;
  count: number;
  /** Learners with progress on any of this module's lessons. */
  learners: number;
  learnersByLesson: Record<string, number>;
  learnerImpact: LearnerImpact | null;
  onChange: (patch: Partial<ModuleRecord>) => void;
  onLessonsChange: (update: (lessons: LessonRecord[]) => LessonRecord[]) => void;
  onMove: (direction: "up" | "down") => void;
  onDeleted: () => void;
  dragItemProps: React.HTMLAttributes<HTMLDivElement>;
  dragHandleProps: React.ButtonHTMLAttributes<HTMLButtonElement>;
  dragClass: string;
}) {
  const { state, run, clear } = useAutosave();
  const savedRef = useRef(module);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  /** Saves a text field; `typed` is a value set this moment (an upload), not yet in `module`. */
  function saveText(field: TextField, typed?: string) {
    const value = (typed ?? module[field] ?? "").trim();
    if (value === (savedRef.current[field] ?? "")) return clear(field);
    void run(field, () =>
      sendJson<ModuleRecord>(`/api/admin/modules/${module.id}`, "PATCH", { [field]: value }),
    ).then((result) => {
      if (!result.ok) return;
      savedRef.current = { ...savedRef.current, [field]: result.data[field] };
      onChange({ [field]: result.data[field] });
    });
  }

  async function reorderLessons(next: LessonRecord[], moved: LessonRecord) {
    const previousIds = module.lessons.map((lesson) => lesson.id);
    onLessonsChange(() => next);
    setAnnouncement(
      `Moved "${moved.title}" to position ${next.indexOf(moved) + 1} of ${next.length}.`,
    );
    const result = await run("order", () =>
      sendJson(`/api/admin/modules/${module.id}/lessons/order`, "PUT", {
        ids: next.map((lesson) => lesson.id),
      }),
    );
    // Not saved: put the lessons back in the order the server has.
    if (!result.ok) onLessonsChange((current) => applyOrder(current, previousIds));
  }

  const lessonIds = module.lessons.map((lesson) => lesson.id);
  const drag = useDragReorder({
    type: "application/x-tli-lesson",
    ids: lessonIds,
    onMove: (from, to) =>
      void reorderLessons(moveIndex(module.lessons, from, to), module.lessons[from]),
  });

  function updateLesson(lessonId: string, patch: Partial<LessonRecord>) {
    onLessonsChange((lessons) =>
      lessons.map((lesson) => (lesson.id === lessonId ? { ...lesson, ...patch } : lesson)),
    );
  }

  const leaveOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
  };

  return (
    <div
      {...dragItemProps}
      className={cn("space-y-3 rounded-lg bg-muted/30 p-4 transition-shadow", dragClass)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <DragHandle
            label={`Move module "${module.title || "untitled"}" (position ${index + 1} of ${count})`}
            {...dragHandleProps}
          />
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Module {index + 1} · {module.lessons.length} lesson
            {module.lessons.length === 1 ? "" : "s"}
          </p>
        </div>
        <SaveStatus state={state} />
      </div>

      <div className="space-y-3">
        <Input
          aria-label="Module title"
          value={module.title}
          placeholder="Module title"
          onChange={(event) => onChange({ title: event.target.value })}
          onBlur={() => saveText("title")}
          onKeyDown={leaveOnEnter}
        />
        <Textarea
          aria-label="Module introduction"
          value={module.description ?? ""}
          placeholder="Introduction (optional): shown above the module's lessons"
          onChange={(event) => onChange({ description: event.target.value })}
          onBlur={() => saveText("description")}
        />
        <div className="grid gap-3 md:grid-cols-2">
          <UploadField
            purpose="file"
            label="Upload this module's download"
            onUploaded={(file) => {
              onChange({ resourceUrl: file.url });
              saveText("resourceUrl", file.url);
            }}
          >
            <Input
              aria-label="Download file URL"
              value={module.resourceUrl ?? ""}
              placeholder="File URL: upload a file or paste a link"
              onChange={(event) => onChange({ resourceUrl: event.target.value })}
              onBlur={() => saveText("resourceUrl")}
              onKeyDown={leaveOnEnter}
            />
          </UploadField>
          <Input
            aria-label="Download button label"
            value={module.resourceLabel ?? ""}
            placeholder="Download label (e.g. Download checklist)"
            onChange={(event) => onChange({ resourceLabel: event.target.value })}
            onBlur={() => saveText("resourceLabel")}
            onKeyDown={leaveOnEnter}
          />
        </div>
        <Hint>{MODULE_DOWNLOAD_HINT}</Hint>
      </div>

      {module.lessons.length === 0 ? (
        <Hint>No lessons yet. Add one under Add lesson below and choose this module.</Hint>
      ) : null}
      {module.lessons.map((lesson, lessonIndex) => (
        <LessonRow
          key={lesson.id}
          lesson={lesson}
          index={lessonIndex}
          count={module.lessons.length}
          learners={learnersByLesson[lesson.id] ?? 0}
          learnerImpact={learnerImpact}
          onChange={(patch) => updateLesson(lesson.id, patch)}
          onQuestionsChange={(update) =>
            onLessonsChange((lessons) =>
              lessons.map((entry) =>
                entry.id === lesson.id ? { ...entry, questions: update(entry.questions) } : entry,
              ),
            )
          }
          onMove={(direction) =>
            void reorderLessons(moveById(module.lessons, lesson.id, direction), lesson)
          }
          onDeleted={() =>
            onLessonsChange((lessons) => lessons.filter((entry) => entry.id !== lesson.id))
          }
          dragItemProps={drag.itemProps(lesson.id)}
          dragHandleProps={drag.handleProps(lesson.id, lessonIndex)}
          dragClass={drag.itemClass(lesson.id)}
        />
      ))}
      <Announcement message={announcement} />

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={index === 0}
          onClick={() => onMove("up")}
        >
          Move module up
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={index === count - 1}
          onClick={() => onMove("down")}
        >
          Move module down
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="min-h-11"
          onClick={() => setConfirmingDelete(true)}
        >
          Delete module
        </Button>
      </div>

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete module "${module.title || "untitled"}"?`}
        confirmLabel="Delete module"
        busyLabel="Deleting…"
        onConfirm={async () => {
          const result = await sendJson(`/api/admin/modules/${module.id}`, "DELETE");
          if (!result.ok) return result.error;
          onDeleted();
          return null;
        }}
      >
        <p>
          {moduleDeleteImpact({ lessons: module.lessons.length, learners })} This can't be undone,
          and it's recorded in the audit log under your name.
        </p>
      </ConfirmDialog>
    </div>
  );
}
