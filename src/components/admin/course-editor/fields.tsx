"use client";

import { LessonMediaType, LessonType } from "@prisma/client";
import { GripVertical } from "lucide-react";

import { Checkbox } from "@/components/ui/checkbox";
import { MEDIA_SOURCES } from "@/lib/lesson-media";
import { cn } from "@/lib/utils";

import type { SaveState } from "./use-autosave";

/** Short help text under a field. */
export function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

/** A checkbox with its label and an explanation underneath. */
export function CheckboxField({
  checked,
  onCheckedChange,
  label,
  hint,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  hint: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <Checkbox checked={checked} onCheckedChange={(value) => onCheckedChange(value === true)} />
        {label}
      </label>
      <div className="pl-7">
        <Hint>{hint}</Hint>
      </div>
    </div>
  );
}

/** "Saving…", "Saved" or "Couldn't save: …" for one section. Read out by screen readers. */
export function SaveStatus({ state, className }: { state: SaveState; className?: string }) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "text-xs",
        state.kind === "error" ? "font-medium text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      {state.kind === "saving"
        ? "Saving…"
        : state.kind === "saved"
          ? "Saved"
          : state.kind === "error"
            ? `Couldn't save: ${state.message}`
            : null}
    </p>
  );
}

/** A visually hidden message read out by screen readers, e.g. where an item was moved. */
export function Announcement({ message }: { message: string }) {
  return (
    <p aria-live="polite" className="sr-only">
      {message}
    </p>
  );
}

export const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

/**
 * The help under the video field. MP4s are now uploaded (src/lib/uploads.ts), so the local hint
 * replaces MEDIA_SOURCES.LOCAL.hint, which still describes copying files into public/videos/.
 */
export function mediaHint(mediaType: LessonMediaType): string {
  return mediaType === LessonMediaType.LOCAL
    ? "Upload an MP4 (H.264 video, up to 500 MB) with the Upload button, or enter a direct https:// link to an .mp4 file. Uploaded files can only be watched by signed-in users."
    : MEDIA_SOURCES[mediaType].hint;
}

export const LESSON_LINK_HINT =
  'Optional link: a download or page for this lesson, shown as a button under the video. Upload a file (PDF, Word, PowerPoint or Excel up to 25 MB, PNG or JPEG up to 10 MB), or enter a path on this site or an https:// link. Without a label the button says "Open resource".';

export const MODULE_DOWNLOAD_HINT =
  "Optional download, such as a checklist or slides: upload a file (PDF, Word, PowerPoint or Excel up to 25 MB, PNG or JPEG up to 10 MB), or enter a path on this site or an https:// link. The label is the button text learners see.";

const MEDIA_TYPES = [LessonMediaType.VIMEO, LessonMediaType.YOUTUBE, LessonMediaType.LOCAL];

export function MediaTypeOptions() {
  return MEDIA_TYPES.map((type) => (
    <option key={type} value={type}>
      {MEDIA_SOURCES[type].name}
    </option>
  ));
}

const LESSON_TYPES = [
  { type: LessonType.VIDEO, name: "Video" },
  { type: LessonType.READING, name: "Reading (text)" },
  { type: LessonType.QUIZ, name: "Quiz" },
];

export function LessonTypeOptions() {
  return LESSON_TYPES.map(({ type, name }) => (
    <option key={type} value={type}>
      {name}
    </option>
  ));
}

/** The drag handle of a module or lesson; it also moves the item with the arrow keys. */
export function DragHandle({
  label,
  className,
  ...props
}: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title="Drag to reorder, or focus and press the up and down arrow keys"
      className={cn(
        "inline-flex min-h-11 min-w-11 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing",
        className,
      )}
      {...props}
    >
      <GripVertical aria-hidden className="size-5" />
    </button>
  );
}
