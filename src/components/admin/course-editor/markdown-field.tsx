"use client";

import { useId, useState } from "react";

import { MarkdownBody } from "@/components/course/markdown-body";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { countWords, formatReadingTime, readingTimeSeconds } from "@/lib/courses";

import { Hint } from "./fields";

export const MARKDOWN_HINT =
  "Markdown: # Heading, **bold**, *italic*, - bullet lists, 1. numbered lists, > quotes and [link text](https://…). HTML isn't shown. Images (![description](/uploads/…)) must be on this site or an https:// link.";

/** A Markdown text with Write and Preview views, and (for a reading) its estimated time. */
export function MarkdownField({
  label,
  value,
  onChange,
  onBlur,
  placeholder,
  showReadingTime = false,
  minRows = 8,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Called when the text field is left, which is when it saves. */
  onBlur?: () => void;
  placeholder?: string;
  showReadingTime?: boolean;
  minRows?: number;
}) {
  const id = useId();
  const [preview, setPreview] = useState(false);
  const words = countWords(value);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <fieldset className="flex gap-1">
          <legend className="sr-only">{label}: view</legend>
          <Button
            type="button"
            size="sm"
            variant={preview ? "ghost" : "secondary"}
            aria-pressed={!preview}
            onClick={() => setPreview(false)}
          >
            Write
          </Button>
          <Button
            type="button"
            size="sm"
            variant={preview ? "secondary" : "ghost"}
            aria-pressed={preview}
            onClick={() => setPreview(true)}
          >
            Preview
          </Button>
        </fieldset>
      </div>
      {preview ? (
        <div className="min-h-24 rounded-lg border bg-background p-4">
          {value.trim() ? (
            <MarkdownBody source={value} />
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
          )}
        </div>
      ) : (
        <Textarea
          id={id}
          value={value}
          rows={minRows}
          placeholder={placeholder}
          className="font-mono text-sm md:text-sm"
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        />
      )}
      {showReadingTime ? (
        <Hint>
          {words} word{words === 1 ? "" : "s"}
          {words > 0 ? ` · about ${formatReadingTime(readingTimeSeconds(value))}` : ""} (estimated
          at 200 words a minute; it counts towards the course's estimated time).
        </Hint>
      ) : null}
      <Hint>{MARKDOWN_HINT}</Hint>
    </div>
  );
}
