"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import { sendJson } from "./api";
import { Hint, SELECT_CLASS } from "./fields";
import type { CopySourceCourse, ModuleRecord } from "./types";

/**
 * Copies a module of another course (with its lessons and quizzes) to the end of this one, for
 * material shared by several role courses. A copy, not a live link: see src/lib/course-copy.ts.
 */
export function CopyModuleForm({
  courseId,
  sources,
  onCopied,
}: {
  courseId: string;
  sources: CopySourceCourse[];
  onCopied: (module: ModuleRecord) => void;
}) {
  const withModules = sources.filter((course) => course.modules.length > 0);
  const [sourceId, setSourceId] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);

  const source = withModules.find((course) => course.id === sourceId);

  if (withModules.length === 0) return null;

  async function copy() {
    setError(null);
    setNotice(null);
    if (!moduleId) return setError("Choose the module to copy.");
    setCopying(true);
    const result = await sendJson<ModuleRecord>(
      `/api/admin/courses/${courseId}/modules/copy`,
      "POST",
      { moduleId },
    );
    setCopying(false);
    if (!result.ok) return setError(result.error);
    onCopied(result.data);
    setNotice(`Copied "${result.data.title}" to the end of this course.`);
    setModuleId("");
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h4 className="font-medium">Copy a module from another course</h4>
      <Hint>
        For material several role courses share, such as a welcome module. The module is copied with
        its lessons and quizzes and added after the existing ones. It's a copy, not a link: each
        course keeps its own lessons, so learners' progress and the completion rules stay separate.
        Later edits to one course don't change the other; edit both if both need it.
      </Hint>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="copy-module-course">Course to copy from</Label>
          <select
            id="copy-module-course"
            className={SELECT_CLASS}
            value={sourceId}
            onChange={(event) => {
              setSourceId(event.target.value);
              setModuleId("");
            }}
          >
            <option value="">Choose a course</option>
            {withModules.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="copy-module-module">Module to copy</Label>
          <select
            id="copy-module-module"
            className={SELECT_CLASS}
            value={moduleId}
            disabled={!source}
            onChange={(event) => setModuleId(event.target.value)}
          >
            <option value="">{source ? "Choose a module" : "Choose a course first"}</option>
            {source?.modules.map((module) => (
              <option key={module.id} value={module.id}>
                {module.title} ({module.lessons} lesson{module.lessons === 1 ? "" : "s"})
              </option>
            ))}
          </select>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full md:w-auto"
        disabled={copying || !moduleId}
        onClick={copy}
      >
        {copying ? "Copying…" : "Copy module"}
      </Button>
    </div>
  );
}
