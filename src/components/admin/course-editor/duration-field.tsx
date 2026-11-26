"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DURATION_INPUT_ERROR,
  formatDurationInput,
  parseDurationInput,
} from "@/lib/course-editing";

import { Hint } from "./fields";

/** Where the duration in the field came from, as shown under it. */
export type DurationSource =
  | { kind: "saved" }
  | { kind: "typed"; detected?: number }
  | { kind: "detecting" }
  | { kind: "detected"; seconds: number; previous?: number }
  | { kind: "failed"; message: string };

export const DURATION_HINT =
  "The video's length, as minutes and seconds (4:30) or seconds (270). It's filled in from the video when the video can be read, and you can always change it. Required: watch progress is measured against it, so a lesson with 0:00 can never be completed.";

/**
 * The lesson duration in minutes and seconds. Shows whether the value was read from the video
 * or typed, and why reading it failed. `onCommit` gets whole seconds when a valid value is left.
 */
export function DurationField({
  seconds,
  source,
  onCommit,
  onDetect,
  canDetect,
  showHint = false,
}: {
  seconds: number;
  source: DurationSource;
  onCommit: (seconds: number) => void;
  onDetect?: () => void;
  canDetect: boolean;
  showHint?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState(() => formatDurationInput(seconds));
  // True while the admin has typed in the field and not left it yet.
  const editingRef = useRef(false);
  const [invalid, setInvalid] = useState(false);

  // A detected duration replaces what's shown, unless the admin is typing in the field.
  useEffect(() => {
    if (!editingRef.current) {
      setDraft(formatDurationInput(seconds));
      setInvalid(false);
    }
  }, [seconds]);

  function commit() {
    editingRef.current = false;
    const parsed = parseDurationInput(draft);
    if (parsed === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(formatDurationInput(parsed));
    if (parsed !== seconds) onCommit(parsed);
  }

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-medium">
        Duration (m:ss)
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-note`}
          value={draft}
          placeholder="4:30"
          onChange={(event) => {
            editingRef.current = true;
            setDraft(event.target.value);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        {onDetect ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 shrink-0"
            disabled={!canDetect || source.kind === "detecting"}
            onClick={onDetect}
          >
            {source.kind === "detecting" ? "Reading…" : "Read from video"}
          </Button>
        ) : null}
      </div>
      <p
        id={`${id}-note`}
        aria-live="polite"
        className={
          invalid || source.kind === "failed"
            ? "text-xs text-destructive"
            : "text-xs text-muted-foreground"
        }
      >
        {invalid ? DURATION_INPUT_ERROR : <DurationNote source={source} seconds={seconds} />}
      </p>
      {showHint ? <Hint>{DURATION_HINT}</Hint> : null}
    </div>
  );
}

function DurationNote({ source, seconds }: { source: DurationSource; seconds: number }) {
  switch (source.kind) {
    case "detecting":
      return "Reading the video's length…";
    case "detected":
      return source.previous !== undefined && source.previous !== source.seconds
        ? `Detected from the video (was ${formatDurationInput(source.previous)}).`
        : "Detected from the video.";
    case "typed":
      return source.detected !== undefined && source.detected !== seconds
        ? `Entered by hand. The video is ${formatDurationInput(source.detected)}.`
        : "Entered by hand.";
    case "failed":
      return `Couldn't read the length: ${source.message} Enter it by hand.`;
    default:
      return seconds > 0 ? `${seconds} seconds.` : null;
  }
}
