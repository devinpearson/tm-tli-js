"use client";

import { useState } from "react";
import { applyOrder, moveById, moveIndex } from "@/lib/course-editing";
import { lessonChangeNotice } from "@/lib/course-impact";
import { AddLessonForm } from "./add-lesson-form";
import { AddModuleForm } from "./add-module-form";
import { sendJson } from "./api";
import { CopyModuleForm } from "./copy-module-form";
import { Announcement, Hint, SaveStatus } from "./fields";
import { ImpactNotice, useCourseImpact } from "./impact-notice";
import { ModuleCard } from "./module-card";
import type { CopySourceCourse, EditorImpact, LessonRecord, ModuleRecord } from "./types";
import { useAutosave } from "./use-autosave";
import { useDragReorder } from "./use-drag-reorder";

/** Section 2: the course's modules and their lessons, in the order learners take them. */
export function ModulesSection({
  courseId,
  modules,
  setModules,
  impact,
  copySources,
}: {
  courseId: string;
  modules: ModuleRecord[];
  setModules: (update: (modules: ModuleRecord[]) => ModuleRecord[]) => void;
  impact: EditorImpact;
  copySources: CopySourceCourse[];
}) {
  const { state, run } = useAutosave();
  const [announcement, setAnnouncement] = useState("");
  // Who adding a required lesson, or ticking Required, affects. Lesson rows don't ask again.
  const { impact: learnerImpact } = useCourseImpact(courseId);

  async function reorderModules(next: ModuleRecord[], moved: ModuleRecord) {
    const previousIds = modules.map((item) => item.id);
    setModules(() => next);
    setAnnouncement(
      `Moved module "${moved.title}" to position ${next.indexOf(moved) + 1} of ${next.length}.`,
    );
    const result = await run("order", () =>
      sendJson(`/api/admin/courses/${courseId}/modules/order`, "PUT", {
        ids: next.map((item) => item.id),
      }),
    );
    // Not saved: put the modules back in the order the server has.
    if (!result.ok) setModules((current) => applyOrder(current, previousIds));
  }

  const drag = useDragReorder({
    type: "application/x-tli-module",
    ids: modules.map((item) => item.id),
    onMove: (from, to) => void reorderModules(moveIndex(modules, from, to), modules[from]),
  });

  function patchModule(moduleId: string, patch: Partial<ModuleRecord>) {
    setModules((current) =>
      current.map((item) => (item.id === moduleId ? { ...item, ...patch } : item)),
    );
  }

  function updateLessons(moduleId: string, update: (lessons: LessonRecord[]) => LessonRecord[]) {
    setModules((current) =>
      current.map((item) =>
        item.id === moduleId ? { ...item, lessons: update(item.lessons) } : item,
      ),
    );
  }

  return (
    <section className="space-y-4 rounded-lg border p-4" aria-labelledby="modules-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-2">
          <h3 id="modules-heading" className="text-lg font-semibold">
            2. Modules & lessons
          </h3>
          <Hint>
            A course is made of modules, and each module holds lessons. A module is a chapter (for
            example "Welcome & term planning") with optional introduction text and a download. A
            lesson is a video, a reading (text) or a quiz. Learners work through modules and lessons
            in the order shown here.
          </Hint>
          <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
            <li>Add a module for each chapter of the course.</li>
            <li>Add lessons to each module under Add lesson, below the modules.</li>
            <li>
              Give every video lesson its video (its duration is read from the video, or you type
              it), every reading its text, and every quiz its questions. Then publish the course in
              Course settings.
            </li>
          </ol>
          <Hint>
            Edits to modules and lessons save by themselves when you leave a field; each module and
            lesson shows whether its changes are saved. Drag the handle (or focus it and press the
            arrow keys), or use the Move buttons, to change the order.
          </Hint>
        </div>
        <SaveStatus state={state} />
      </div>

      <ImpactNotice message={learnerImpact ? lessonChangeNotice(learnerImpact) : null} />

      <AddModuleForm
        courseId={courseId}
        onAdded={(added) => setModules((current) => [...current, added])}
      />
      <CopyModuleForm
        courseId={courseId}
        sources={copySources}
        onCopied={(copied) => setModules((current) => [...current, copied])}
      />

      {modules.map((item, index) => (
        <ModuleCard
          key={item.id}
          module={item}
          index={index}
          count={modules.length}
          learners={impact.learnersByModule[item.id] ?? 0}
          learnersByLesson={impact.learnersByLesson}
          learnerImpact={learnerImpact}
          onChange={(patch) => patchModule(item.id, patch)}
          onLessonsChange={(update) => updateLessons(item.id, update)}
          onMove={(direction) => void reorderModules(moveById(modules, item.id, direction), item)}
          onDeleted={() => setModules((current) => current.filter((entry) => entry.id !== item.id))}
          dragItemProps={drag.itemProps(item.id)}
          dragHandleProps={drag.handleProps(item.id, index)}
          dragClass={drag.itemClass(item.id)}
        />
      ))}
      <Announcement message={announcement} />

      {modules.length > 0 ? (
        <AddLessonForm
          modules={modules}
          onAdded={(moduleId, lesson) => updateLessons(moduleId, (lessons) => [...lessons, lesson])}
        />
      ) : (
        <Hint>Add your first module above; the Add lesson form appears once a module exists.</Hint>
      )}
    </section>
  );
}
