"use client";

import { useState } from "react";

import { mediaValue } from "@/lib/lesson-media";

import { CourseSettingsSection } from "./course-editor/course-settings";
import { DeleteCourseSection } from "./course-editor/delete-course";
import { ModulesSection } from "./course-editor/modules-section";
import type { CourseRecord, EditorImpact } from "./course-editor/types";

export type { CourseRecord, EditorImpact } from "./course-editor/types";

/**
 * The course editor: settings, modules and lessons, and deleting the course. The pieces live in
 * ./course-editor/.
 *
 * One save model throughout: every change saves itself (text and numbers when the field is left,
 * checkboxes, video sources and ordering straight away), and each section says "Saving…",
 * "Saved" or "Couldn't save: <reason>". Only creating a module or lesson has a button, and
 * deleting asks first.
 */
export function CourseEditor({
  initialCourse,
  impact,
}: {
  initialCourse: CourseRecord;
  impact: EditorImpact;
}) {
  const { modules: initialModules, ...initialSettings } = initialCourse;
  const [settings, setSettings] = useState(initialSettings);
  const [modules, setModules] = useState(initialModules);

  const lessonProblems = modules
    .flatMap((item) => item.lessons)
    .filter((lesson) => lesson.durationSeconds <= 0 || !mediaValue(lesson)).length;

  return (
    <div className="space-y-6">
      <CourseSettingsSection
        initial={initialSettings}
        lessonProblems={lessonProblems}
        onSaved={setSettings}
      />
      <ModulesSection
        courseId={settings.id}
        modules={modules}
        setModules={(update) => setModules(update)}
        impact={impact}
      />
      <DeleteCourseSection
        courseId={settings.id}
        title={settings.title}
        impact={{ ...impact.course, officerTraining: settings.officerTraining }}
      />
    </div>
  );
}
