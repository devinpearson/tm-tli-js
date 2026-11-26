"use client";

import { useState } from "react";

import { UploadField } from "@/components/admin/upload-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { sendJson } from "./api";
import { Hint, MODULE_DOWNLOAD_HINT } from "./fields";
import type { ModuleRecord } from "./types";

const EMPTY = { title: "", description: "", resourceUrl: "", resourceLabel: "" };

/** Adds a module after the existing ones. Creating is the one thing with a button. */
export function AddModuleForm({
  courseId,
  onAdded,
}: {
  courseId: string;
  onAdded: (module: ModuleRecord) => void;
}) {
  const [draft, setDraft] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  async function addModule() {
    setError(null);
    if (!draft.title.trim()) return setError("Give the module a title.");
    setAdding(true);
    const result = await sendJson<ModuleRecord>(
      `/api/admin/courses/${courseId}/modules`,
      "POST",
      draft,
    );
    setAdding(false);
    if (!result.ok) return setError(result.error);
    onAdded({
      ...result.data,
      description: result.data.description ?? null,
      resourceUrl: result.data.resourceUrl ?? null,
      resourceLabel: result.data.resourceLabel ?? null,
      lessons: [],
    });
    setDraft(EMPTY);
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h4 className="font-medium">Add module</h4>
      <div className="grid gap-3">
        <Hint>New modules are added after the existing ones. Only the title is required.</Hint>
        <Input
          aria-label="Module title"
          placeholder="Module title"
          value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
        />
        <Textarea
          aria-label="Module introduction"
          placeholder="Introduction (optional): shown above the module's lessons"
          value={draft.description}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
        />
        <Hint>{MODULE_DOWNLOAD_HINT}</Hint>
        <div className="grid gap-3 md:grid-cols-2">
          <UploadField
            purpose="file"
            label="Upload the new module's download"
            onUploaded={(file) => setDraft((current) => ({ ...current, resourceUrl: file.url }))}
          >
            <Input
              aria-label="Download file URL"
              placeholder="File URL: upload a file or paste a link"
              value={draft.resourceUrl}
              onChange={(event) => setDraft({ ...draft, resourceUrl: event.target.value })}
            />
          </UploadField>
          <Input
            aria-label="Download button label"
            placeholder="Download label (e.g. Download checklist)"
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
          onClick={addModule}
        >
          {adding ? "Adding…" : "Add module"}
        </Button>
      </div>
    </div>
  );
}
