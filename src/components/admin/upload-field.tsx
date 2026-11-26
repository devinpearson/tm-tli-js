"use client";

import { Upload } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { type UploadedFile, uploadFile } from "@/components/admin/course-editor/api";
import { Button } from "@/components/ui/button";
import {
  acceptAttribute,
  allowedTypesText,
  formatBytes,
  maxBytesFor,
  type UploadPurpose,
} from "@/lib/uploads";

type Status =
  | { kind: "idle" }
  | { kind: "uploading"; name: string; fraction: number }
  | { kind: "error"; message: string }
  | { kind: "done"; file: UploadedFile };

/**
 * A URL field with an "Upload" button beside it. The chosen file is uploaded with progress (and
 * can be cancelled); on success `onUploaded` gets the stored file, whose `url` the caller puts in
 * the field and saves as if the admin had typed it.
 */
export function UploadField({
  purpose,
  onUploaded,
  label,
  children,
}: {
  purpose: UploadPurpose;
  onUploaded: (file: UploadedFile) => void;
  /** What the button uploads, for screen readers, e.g. "Upload a video file". */
  label: string;
  /** The URL input. */
  children: React.ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const statusId = useId();

  // Leaving the editor mid-upload cancels it.
  useEffect(() => () => abortRef.current?.abort(), []);

  async function start(file: File) {
    const limit = maxBytesFor(purpose);
    if (file.size > limit) {
      setStatus({
        kind: "error",
        message: `That file is ${formatBytes(file.size)}; uploads here can be at most ${formatBytes(limit)}.`,
      });
      return;
    }
    if (file.size === 0) {
      setStatus({ kind: "error", message: "That file is empty." });
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus({ kind: "uploading", name: file.name, fraction: 0 });
    const result = await uploadFile(file, purpose, {
      signal: controller.signal,
      onProgress: (fraction) =>
        setStatus((current) => (current.kind === "uploading" ? { ...current, fraction } : current)),
    });
    abortRef.current = null;
    if (!result.ok) {
      setStatus({ kind: "error", message: result.error });
      return;
    }
    setStatus({ kind: "done", file: result.data });
    onUploaded(result.data);
  }

  const uploading = status.kind === "uploading";
  const percent = uploading ? Math.round(status.fraction * 100) : 0;

  return (
    <div className="space-y-1">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        <input
          ref={inputRef}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          accept={acceptAttribute(purpose)}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void start(file);
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11 shrink-0"
          aria-label={label}
          aria-describedby={statusId}
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          <Upload aria-hidden />
          Upload
        </Button>
      </div>

      <div id={statusId} role="status" aria-live="polite" className="text-xs">
        {status.kind === "uploading" ? (
          <div className="flex items-center gap-2">
            <div
              className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={`Uploading ${status.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <div
                className="h-full bg-primary transition-[width]"
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="shrink-0 text-muted-foreground tabular-nums">{percent}%</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => abortRef.current?.abort()}
            >
              Cancel
            </Button>
          </div>
        ) : status.kind === "error" ? (
          <p className="font-medium text-destructive">Upload failed: {status.message}</p>
        ) : status.kind === "done" ? (
          <p className="text-muted-foreground">
            Uploaded {status.file.originalName} ({formatBytes(status.file.sizeBytes)}).
          </p>
        ) : (
          <p className="sr-only">Allowed: {allowedTypesText(purpose)}.</p>
        )}
      </div>
    </div>
  );
}
