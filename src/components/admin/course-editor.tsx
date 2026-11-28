"use client";

import { useState } from "react";

import { formatEstimatedDuration, getLessonEstimateSeconds } from "@/lib/courses";
import { lessonSetupProblem } from "@/lib/lesson-setup";

import { CourseSettingsSection } from "./course-editor/course-settings";
import { DeleteCourseSection } from "./course-editor/delete-course";
import { ModulesSection } from "./course-editor/modules-section";
import type { CopySourceCourse, CourseRecord, EditorImpact } from "./course-editor/types";

export type { CopySourceCourse, CourseRecord, EditorImpact } from "./course-editor/types";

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
  timeZone,
  copySources,
}: {
  initialCourse: CourseRecord;
  impact: EditorImpact;
  /** The district's time zone (TLI_TIME_ZONE), for the schedule fields. */
  timeZone: string;
  /** Other courses and their modules, for copying a module in. */
  copySources: CopySourceCourse[];
}) {
  const { modules: initialModules, ...initialSettings } = initialCourse;
  const [settings, setSettings] = useState(initialSettings);
  const [modules, setModules] = useState(initialModules);

  // What learners see as the course's time while lessons have lengths (backlog 7.9).
  const lessonsSeconds = modules
    .flatMap((item) => item.lessons)
    .reduce((sum, lesson) => sum + getLessonEstimateSeconds(lesson), 0);
  const lessonsEstimate = lessonsSeconds > 0 ? formatEstimatedDuration(lessonsSeconds) : null;

  const lessonProblems = modules
    .flatMap((item) => item.lessons)
    .filter((lesson) => lessonSetupProblem(lesson) !== null).length;

  return (
    <div className="space-y-6">
      <CourseSettingsSection
        initial={initialSettings}
        lessonProblems={lessonProblems}
        lessonsEstimate={lessonsEstimate}
        timeZone={timeZone}
        onSaved={setSettings}
      />
      <ModulesSection
        courseId={settings.id}
        modules={modules}
        setModules={(update) => setModules(update)}
        impact={impact}
        copySources={copySources}
      />
      <DeleteCourseSection
        courseId={settings.id}
        title={settings.title}
        impact={{ ...impact.course, officerTraining: settings.officerTraining }}
      />
    </div>
  );
}
