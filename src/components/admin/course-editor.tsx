"use client";

import { LessonMediaType } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MEDIA_SOURCES, type MediaField, mediaValue } from "@/lib/lesson-media";

type LessonRecord = {
  id: string;
  title: string;
  mediaType: LessonMediaType;
  vimeoId: string | null;
  youtubeId: string | null;
  videoUrl: string | null;
  durationSeconds: number;
  sortOrder: number;
  required: boolean;
  resourceUrl: string | null;
  resourceLabel: string | null;
};

type Course = {
  id: string;
  title: string;
  slug: string;
  objectives: string | null;
  estimatedMinutes: number;
  published: boolean;
  minWatchPercent: number;
  minTotalPlayedSeconds: number | null;
  requireAttestation: boolean;
  enforceSequence: boolean;
  officerTraining: boolean;
  modules: Array<{
    id: string;
    title: string;
    description: string | null;
    resourceUrl: string | null;
    resourceLabel: string | null;
    sortOrder: number;
    lessons: LessonRecord[];
  }>;
};

/** Short help text under a field. */
function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

/** A checkbox with its label and an explanation underneath. */
function CheckboxField({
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

const DURATION_HINT =
  "The video's length in seconds (for 4:30 enter 270). Required: watch progress is measured against it, so a lesson with 0 can never be completed.";

const MEDIA_TYPES = [LessonMediaType.VIMEO, LessonMediaType.YOUTUBE, LessonMediaType.LOCAL];
const MEDIA_FIELDS: MediaField[] = ["vimeoId", "youtubeId", "videoUrl"];

function MediaTypeOptions() {
  return MEDIA_TYPES.map((type) => (
    <option key={type} value={type}>
      {MEDIA_SOURCES[type].name}
    </option>
  ));
}

function emptyLesson(moduleId: string) {
  return {
    moduleId,
    title: "",
    mediaType: LessonMediaType.VIMEO as LessonMediaType,
    vimeoId: "",
    youtubeId: "",
    videoUrl: "",
    durationSeconds: 300,
    required: true,
  };
}

export function CourseEditor({ initialCourse }: { initialCourse: Course }) {
  const router = useRouter();
  const [course, setCourse] = useState(initialCourse);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [newModuleTitle, setNewModuleTitle] = useState("");
  const [newModuleDescription, setNewModuleDescription] = useState("");
  const [newModuleResourceUrl, setNewModuleResourceUrl] = useState("");
  const [newModuleResourceLabel, setNewModuleResourceLabel] = useState("");
  const [newLesson, setNewLesson] = useState(emptyLesson(initialCourse.modules[0]?.id ?? ""));
  const [addLessonError, setAddLessonError] = useState<string | null>(null);
  const [addModuleError, setAddModuleError] = useState<string | null>(null);
  const [moduleErrors, setModuleErrors] = useState<Record<string, string>>({});
  const [lessonErrors, setLessonErrors] = useState<Record<string, string>>({});

  function patchLesson(moduleId: string, lessonId: string, patch: Partial<LessonRecord>) {
    setCourse((current) => ({
      ...current,
      modules: current.modules.map((item) =>
        item.id === moduleId
          ? {
              ...item,
              lessons: item.lessons.map((entry) =>
                entry.id === lessonId ? { ...entry, ...patch } : entry,
              ),
            }
          : item,
      ),
    }));
  }

  async function saveCourse() {
    setSaving(true);
    setMessage(null);
    setError(null);

    const response = await fetch(`/api/admin/courses/${course.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: course.title,
        slug: course.slug,
        objectives: course.objectives ?? "",
        estimatedMinutes: course.estimatedMinutes,
        published: course.published,
        minWatchPercent: course.minWatchPercent,
        minTotalPlayedSeconds: course.minTotalPlayedSeconds,
        requireAttestation: course.requireAttestation,
        enforceSequence: course.enforceSequence,
        officerTraining: course.officerTraining,
      }),
    });

    setSaving(false);
    if (!response.ok) {
      setError("Unable to save course settings.");
      return;
    }

    setMessage("Course settings saved.");
    router.refresh();
  }

  async function addModule() {
    setAddModuleError(null);
    if (!newModuleTitle.trim()) return setAddModuleError("Give the module a title.");
    const response = await fetch(`/api/admin/courses/${course.id}/modules`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: newModuleTitle,
        description: newModuleDescription,
        resourceUrl: newModuleResourceUrl,
        resourceLabel: newModuleResourceLabel,
      }),
    });
    const moduleRecord = await response.json().catch(() => ({}));
    if (!response.ok) {
      setAddModuleError(moduleRecord.error ?? "Unable to add module.");
      return;
    }
    setCourse((current) => ({
      ...current,
      modules: [
        ...current.modules,
        {
          ...moduleRecord,
          description: moduleRecord.description ?? null,
          resourceUrl: moduleRecord.resourceUrl ?? null,
          resourceLabel: moduleRecord.resourceLabel ?? null,
          lessons: [],
        },
      ],
    }));
    setNewModuleTitle("");
    setNewModuleDescription("");
    setNewModuleResourceUrl("");
    setNewModuleResourceLabel("");
    if (!newLesson.moduleId) {
      setNewLesson(emptyLesson(moduleRecord.id));
    }
    router.refresh();
  }

  async function updateModule(moduleId: string, data: Record<string, unknown>) {
    const response = await fetch(`/api/admin/modules/${moduleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await response.json().catch(() => ({}));
    setModuleErrors(({ [moduleId]: _previous, ...rest }) =>
      response.ok ? rest : { ...rest, [moduleId]: result.error ?? "Unable to save the module." },
    );
    router.refresh();
  }

  async function addLesson() {
    setAddLessonError(null);
    const source = MEDIA_SOURCES[newLesson.mediaType];
    if (!newLesson.moduleId) return setAddLessonError("Choose a module for the lesson.");
    if (!newLesson.title.trim()) return setAddLessonError("Give the lesson a title.");
    if (!newLesson[source.field].trim()) {
      return setAddLessonError(`Enter the ${source.inputLabel.toLowerCase()}.`);
    }

    const response = await fetch(`/api/admin/modules/${newLesson.moduleId}/lessons`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newLesson),
    });
    const lesson = await response.json();
    if (!response.ok) {
      setAddLessonError(lesson.error ?? "Unable to add lesson.");
      return;
    }

    setCourse((current) => ({
      ...current,
      modules: current.modules.map((module) =>
        module.id === newLesson.moduleId
          ? { ...module, lessons: [...module.lessons, lesson] }
          : module,
      ),
    }));
    setNewLesson((current) => emptyLesson(current.moduleId));
    router.refresh();
  }

  async function updateLesson(
    lessonId: string,
    data: Record<string, unknown>,
    moduleId?: string,
  ): Promise<void> {
    const response = await fetch(`/api/admin/lessons/${lessonId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await response.json().catch(() => ({}));
    setLessonErrors(({ [lessonId]: _previous, ...rest }) =>
      response.ok ? rest : { ...rest, [lessonId]: result.error ?? "Unable to save the lesson." },
    );
    // The server tidies video references (a pasted YouTube link becomes its ID): show what it kept.
    if (response.ok && moduleId) {
      patchLesson(moduleId, lessonId, {
        mediaType: result.mediaType,
        vimeoId: result.vimeoId,
        youtubeId: result.youtubeId,
        videoUrl: result.videoUrl,
      });
    }
    router.refresh();
  }

  async function deleteLesson(lessonId: string, moduleId: string) {
    await fetch(`/api/admin/lessons/${lessonId}`, { method: "DELETE" });
    setCourse((current) => ({
      ...current,
      modules: current.modules.map((module) =>
        module.id === moduleId
          ? {
              ...module,
              lessons: module.lessons.filter((lesson) => lesson.id !== lessonId),
            }
          : module,
      ),
    }));
    router.refresh();
  }

  async function moveLesson(moduleId: string, lessonId: string, direction: "up" | "down") {
    const moduleRecord = course.modules.find((module) => module.id === moduleId);
    if (!moduleRecord) return;

    const index = moduleRecord.lessons.findIndex((lesson) => lesson.id === lessonId);
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= moduleRecord.lessons.length) {
      return;
    }

    const reordered = [...moduleRecord.lessons];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    await Promise.all(
      reordered.map((lesson, sortOrder) =>
        fetch(`/api/admin/lessons/${lesson.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sortOrder }),
        }),
      ),
    );

    setCourse((current) => ({
      ...current,
      modules: current.modules.map((module) =>
        module.id === moduleId
          ? {
              ...module,
              lessons: reordered.map((lesson, sortOrder) => ({ ...lesson, sortOrder })),
            }
          : module,
      ),
    }));
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-lg border p-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">1. Course settings</h3>
          <Hint>
            What learners see in the course list, and the rules a learner must meet to complete the
            course. Changes here are only kept when you press Save settings.
          </Hint>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={course.title}
              onChange={(event) => setCourse({ ...course, title: event.target.value })}
            />
            <Hint>Shown on the dashboard, the course list and the course page.</Hint>
          </div>
          <div className="space-y-2">
            <Label htmlFor="slug">Slug</Label>
            <Input
              id="slug"
              value={course.slug}
              onChange={(event) => setCourse({ ...course, slug: event.target.value })}
            />
            <Hint>
              The course's web address: /courses/{course.slug || "your-slug"}. Lowercase words
              joined by hyphens. Changing it breaks links that have already been shared.
            </Hint>
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="objectives">Objectives</Label>
            <Textarea
              id="objectives"
              value={course.objectives ?? ""}
              onChange={(event) => setCourse({ ...course, objectives: event.target.value })}
            />
            <Hint>
              A sentence or two on what officers will be able to do afterwards. Shown at the top of
              the course page.
            </Hint>
          </div>
          <div className="space-y-2">
            <Label htmlFor="estimatedMinutes">Estimated time (minutes)</Label>
            <Input
              id="estimatedMinutes"
              type="number"
              value={course.estimatedMinutes}
              onChange={(event) =>
                setCourse({
                  ...course,
                  estimatedMinutes: Number(event.target.value),
                })
              }
            />
            <Hint>
              Only shown while lessons have no durations. Once lesson durations are filled in,
              learners see the total of those instead.
            </Hint>
          </div>
          <div className="space-y-2">
            <Label htmlFor="minWatchPercent">Watch requirement per lesson (%)</Label>
            <Input
              id="minWatchPercent"
              type="number"
              value={course.minWatchPercent}
              onChange={(event) =>
                setCourse({
                  ...course,
                  minWatchPercent: Number(event.target.value),
                })
              }
            />
            <Hint>
              How much of each required lesson a learner must actually play to complete it. With 90,
              a 10-minute video counts as watched after 9 minutes of playback. Learners can't skip
              ahead past what they've watched.
            </Hint>
          </div>
          <div className="space-y-2">
            <Label htmlFor="minTotalPlayedSeconds">
              Minimum total watch time (seconds, optional)
            </Label>
            <Input
              id="minTotalPlayedSeconds"
              type="number"
              value={course.minTotalPlayedSeconds ?? ""}
              onChange={(event) =>
                setCourse({
                  ...course,
                  minTotalPlayedSeconds: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
            <Hint>
              An extra rule on top of the per-lesson requirement: total playback across all lessons
              (for 30 minutes enter 1800). Leave empty to rely on the per-lesson requirement alone.
            </Hint>
          </div>
        </div>

        <div className="space-y-3">
          <CheckboxField
            checked={course.published}
            onCheckedChange={(published) => setCourse({ ...course, published })}
            label="Published"
            hint="Learners only see published courses. Leave this off while you build the course, and publish once every lesson has a video and a duration."
          />
          <CheckboxField
            checked={course.requireAttestation}
            onCheckedChange={(requireAttestation) => setCourse({ ...course, requireAttestation })}
            label="Require attestation"
            hint="After watching, learners must confirm they completed the training and understand their role before the course counts as complete."
          />
          <CheckboxField
            checked={course.enforceSequence}
            onCheckedChange={(enforceSequence) => setCourse({ ...course, enforceSequence })}
            label="Enforce lesson sequence"
            hint="Learners take lessons in the order shown below: each lesson unlocks once every required lesson before it meets the watch requirement. Optional lessons never hold anything back, and lessons a learner has already started stay open."
          />
          <CheckboxField
            checked={course.officerTraining}
            onCheckedChange={(officerTraining) => setCourse({ ...course, officerTraining })}
            label="Counts towards officer training"
            hint="Completions count for the learner's club in the training round they fall in, on the Clubs report (Distinguished Club Program goal 9: four of seven club officers trained per round). Learners who finished it in an earlier round can start it again to count for the current round."
          />
        </div>

        {message ? <p className="text-sm text-primary">{message}</p> : null}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <Button
          type="button"
          className="min-h-11 w-full md:w-auto"
          disabled={saving}
          onClick={saveCourse}
        >
          {saving ? "Saving..." : "Save settings"}
        </Button>
      </section>

      <section className="space-y-4 rounded-lg border p-4">
        <div className="space-y-2">
          <h3 className="text-lg font-semibold">2. Modules & lessons</h3>
          <Hint>
            A course is made of modules, and each module holds lessons. A module is a chapter (for
            example "Welcome & term planning") with optional introduction text and a download. A
            lesson is one video. Learners work through modules and lessons in the order shown here.
          </Hint>
          <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
            <li>Add a module for each chapter of the course.</li>
            <li>Add lessons to each module under Add lesson, below the modules.</li>
            <li>
              Give every lesson its video and its duration in seconds, then publish the course in
              Course settings.
            </li>
          </ol>
          <Hint>
            Edits to existing modules and lessons save automatically when you leave a field.
          </Hint>
        </div>
        <div className="space-y-3 rounded-lg border p-4">
          <h4 className="font-medium">Add module</h4>
          <div className="grid gap-3">
            <Hint>New modules are added after the existing ones. Only the title is required.</Hint>
            <Input
              aria-label="Module title"
              placeholder="Module title"
              value={newModuleTitle}
              onChange={(event) => setNewModuleTitle(event.target.value)}
            />
            <Textarea
              aria-label="Module introduction"
              placeholder="Introduction (optional): shown above the module's lessons"
              value={newModuleDescription}
              onChange={(event) => setNewModuleDescription(event.target.value)}
            />
            <Hint>
              Optional download, such as a checklist or slides: put the file in public/files/ and
              enter /files/name.pdf, or paste an https:// link. The label is the button text
              learners see.
            </Hint>
            <div className="grid gap-3 md:grid-cols-2">
              <Input
                aria-label="Download file URL"
                placeholder="File URL (e.g. /files/checklist.pdf)"
                value={newModuleResourceUrl}
                onChange={(event) => setNewModuleResourceUrl(event.target.value)}
              />
              <Input
                aria-label="Download button label"
                placeholder="Download label (e.g. Download checklist)"
                value={newModuleResourceLabel}
                onChange={(event) => setNewModuleResourceLabel(event.target.value)}
              />
            </div>
            {addModuleError ? <p className="text-sm text-destructive">{addModuleError}</p> : null}
            <Button type="button" className="min-h-11 w-full md:w-auto" onClick={addModule}>
              Add module
            </Button>
          </div>
        </div>

        {course.modules.map((module) => (
          <div key={module.id} className="space-y-3 rounded-lg bg-muted/30 p-4">
            <div className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Module {course.modules.indexOf(module) + 1} · {module.lessons.length} lesson
                {module.lessons.length === 1 ? "" : "s"}
              </p>
              <Input
                aria-label="Module title"
                value={module.title}
                placeholder="Module title"
                onChange={(event) =>
                  setCourse((current) => ({
                    ...current,
                    modules: current.modules.map((item) =>
                      item.id === module.id ? { ...item, title: event.target.value } : item,
                    ),
                  }))
                }
                onBlur={() => updateModule(module.id, { title: module.title })}
              />
              <Textarea
                aria-label="Module introduction"
                value={module.description ?? ""}
                placeholder="Introduction (optional): shown above the module's lessons"
                onChange={(event) =>
                  setCourse((current) => ({
                    ...current,
                    modules: current.modules.map((item) =>
                      item.id === module.id ? { ...item, description: event.target.value } : item,
                    ),
                  }))
                }
                onBlur={() =>
                  updateModule(module.id, {
                    description: module.description,
                  })
                }
              />
              <div className="grid gap-3 md:grid-cols-2">
                <Input
                  aria-label="Download file URL"
                  value={module.resourceUrl ?? ""}
                  placeholder="File URL (e.g. /files/checklist.pdf)"
                  onChange={(event) =>
                    setCourse((current) => ({
                      ...current,
                      modules: current.modules.map((item) =>
                        item.id === module.id ? { ...item, resourceUrl: event.target.value } : item,
                      ),
                    }))
                  }
                  onBlur={() =>
                    updateModule(module.id, {
                      resourceUrl: module.resourceUrl,
                    })
                  }
                />
                <Input
                  aria-label="Download button label"
                  value={module.resourceLabel ?? ""}
                  placeholder="Download label (e.g. Download checklist)"
                  onChange={(event) =>
                    setCourse((current) => ({
                      ...current,
                      modules: current.modules.map((item) =>
                        item.id === module.id
                          ? { ...item, resourceLabel: event.target.value }
                          : item,
                      ),
                    }))
                  }
                  onBlur={() =>
                    updateModule(module.id, {
                      resourceLabel: module.resourceLabel,
                    })
                  }
                />
              </div>
            </div>
            {moduleErrors[module.id] ? (
              <p className="text-xs text-destructive">{moduleErrors[module.id]}</p>
            ) : null}
            {module.lessons.length === 0 ? (
              <Hint>No lessons yet. Add one under Add lesson below and choose this module.</Hint>
            ) : null}
            {module.lessons.map((lesson, index) => (
              <div key={lesson.id} className="space-y-3 rounded-lg border bg-background p-4">
                <div className="grid gap-3 md:grid-cols-2">
                  <Input
                    aria-label="Lesson title"
                    value={lesson.title}
                    placeholder="Lesson title"
                    onChange={(event) =>
                      setCourse((current) => ({
                        ...current,
                        modules: current.modules.map((item) =>
                          item.id === module.id
                            ? {
                                ...item,
                                lessons: item.lessons.map((entry) =>
                                  entry.id === lesson.id
                                    ? { ...entry, title: event.target.value }
                                    : entry,
                                ),
                              }
                            : item,
                        ),
                      }))
                    }
                    onBlur={() => updateLesson(lesson.id, { title: lesson.title })}
                  />

                  <select
                    aria-label="Video source"
                    className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm"
                    value={lesson.mediaType}
                    onChange={(event) => {
                      const mediaType = event.target.value as LessonMediaType;
                      const switched = { ...lesson, mediaType };
                      patchLesson(module.id, lesson.id, { mediaType });
                      // Save now only if this source already has a video; otherwise it's saved
                      // together with the link the admin enters next.
                      if (mediaValue(switched)) {
                        const field = MEDIA_SOURCES[mediaType].field;
                        void updateLesson(
                          lesson.id,
                          { mediaType, [field]: switched[field] },
                          module.id,
                        );
                      }
                    }}
                  >
                    <MediaTypeOptions />
                  </select>

                  <Input
                    aria-label={MEDIA_SOURCES[lesson.mediaType].inputLabel}
                    value={mediaValue(lesson)}
                    placeholder={MEDIA_SOURCES[lesson.mediaType].placeholder}
                    onChange={(event) =>
                      patchLesson(module.id, lesson.id, {
                        [MEDIA_SOURCES[lesson.mediaType].field]: event.target.value,
                      })
                    }
                    onBlur={() => {
                      const field = MEDIA_SOURCES[lesson.mediaType].field;
                      const value = lesson[field]?.trim() ?? "";
                      if (!value) return;
                      // Clear the other sources so a lesson only ever has one video.
                      const others = Object.fromEntries(
                        MEDIA_FIELDS.filter((f) => f !== field).map((f) => [f, null]),
                      );
                      void updateLesson(
                        lesson.id,
                        { mediaType: lesson.mediaType, [field]: value, ...others },
                        module.id,
                      );
                    }}
                  />

                  <Input
                    aria-label="Duration in seconds"
                    type="number"
                    min={0}
                    value={lesson.durationSeconds}
                    placeholder="Duration seconds"
                    onChange={(event) =>
                      setCourse((current) => ({
                        ...current,
                        modules: current.modules.map((item) =>
                          item.id === module.id
                            ? {
                                ...item,
                                lessons: item.lessons.map((entry) =>
                                  entry.id === lesson.id
                                    ? {
                                        ...entry,
                                        durationSeconds: Number(event.target.value),
                                      }
                                    : entry,
                                ),
                              }
                            : item,
                        ),
                      }))
                    }
                    onBlur={() =>
                      updateLesson(lesson.id, {
                        durationSeconds: lesson.durationSeconds,
                      })
                    }
                  />
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <Checkbox
                      checked={lesson.required}
                      onCheckedChange={(value) => {
                        const required = value === true;
                        void updateLesson(lesson.id, { required });
                        setCourse((current) => ({
                          ...current,
                          modules: current.modules.map((item) =>
                            item.id === module.id
                              ? {
                                  ...item,
                                  lessons: item.lessons.map((entry) =>
                                    entry.id === lesson.id ? { ...entry, required } : entry,
                                  ),
                                }
                              : item,
                          ),
                        }));
                      }}
                    />
                    Required lesson
                  </label>
                </div>
                {lesson.durationSeconds <= 0 ? (
                  <p className="text-xs text-destructive">
                    Set the duration in seconds: without it learners can't complete this lesson.
                  </p>
                ) : null}
                {!mediaValue(lesson) ? (
                  <p className="text-xs text-destructive">
                    Add the {MEDIA_SOURCES[lesson.mediaType].inputLabel.toLowerCase()}: learners
                    will see no video.
                  </p>
                ) : null}
                {lessonErrors[lesson.id] ? (
                  <p className="text-xs text-destructive">{lessonErrors[lesson.id]}</p>
                ) : null}
                <Hint>{MEDIA_SOURCES[lesson.mediaType].hint}</Hint>
                <Hint>
                  Optional lessons don't count towards completion or the course percentage.
                </Hint>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={index === 0}
                    onClick={() => moveLesson(module.id, lesson.id, "up")}
                  >
                    Move up
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={index === module.lessons.length - 1}
                    onClick={() => moveLesson(module.id, lesson.id, "down")}
                  >
                    Move down
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    className="min-h-11"
                    onClick={() => deleteLesson(lesson.id, module.id)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ))}

        {course.modules.length > 0 ? (
          <div className="space-y-3 rounded-lg border p-4">
            <h4 className="font-medium">Add lesson</h4>
            <Hint>
              Choose the module, give the lesson a title, pick where the video is hosted and enter
              its length. New lessons are required and go to the end of the module; use Move up and
              Move down to reorder them.
            </Hint>
            <div className="grid gap-3 md:grid-cols-2">
              <select
                aria-label="Module"
                className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm"
                value={newLesson.moduleId}
                onChange={(event) => setNewLesson({ ...newLesson, moduleId: event.target.value })}
              >
                {course.modules.map((module) => (
                  <option key={module.id} value={module.id}>
                    {module.title}
                  </option>
                ))}
              </select>
              <Input
                aria-label="Lesson title"
                placeholder="Lesson title"
                value={newLesson.title}
                onChange={(event) => setNewLesson({ ...newLesson, title: event.target.value })}
              />
              <select
                aria-label="Video source"
                className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm"
                value={newLesson.mediaType}
                onChange={(event) =>
                  setNewLesson({
                    ...newLesson,
                    mediaType: event.target.value as LessonMediaType,
                  })
                }
              >
                <MediaTypeOptions />
              </select>
              <div className="space-y-1">
                <Input
                  aria-label={MEDIA_SOURCES[newLesson.mediaType].inputLabel}
                  placeholder={MEDIA_SOURCES[newLesson.mediaType].placeholder}
                  value={newLesson[MEDIA_SOURCES[newLesson.mediaType].field]}
                  onChange={(event) =>
                    setNewLesson({
                      ...newLesson,
                      [MEDIA_SOURCES[newLesson.mediaType].field]: event.target.value,
                    })
                  }
                />
                <Hint>{MEDIA_SOURCES[newLesson.mediaType].hint}</Hint>
              </div>
              <div className="space-y-1">
                <Input
                  aria-label="Duration in seconds"
                  type="number"
                  min={0}
                  placeholder="Duration (seconds)"
                  value={newLesson.durationSeconds}
                  onChange={(event) =>
                    setNewLesson({
                      ...newLesson,
                      durationSeconds: Number(event.target.value),
                    })
                  }
                />
                <Hint>{DURATION_HINT}</Hint>
              </div>
            </div>
            {addLessonError ? <p className="text-sm text-destructive">{addLessonError}</p> : null}
            <Button type="button" className="min-h-11 w-full md:w-auto" onClick={addLesson}>
              Add lesson
            </Button>
          </div>
        ) : (
          <Hint>
            Add your first module above; the Add lesson form appears once a module exists.
          </Hint>
        )}
      </section>
    </div>
  );
}
