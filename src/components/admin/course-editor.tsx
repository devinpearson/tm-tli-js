"use client";

import { LessonMediaType } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type LessonRecord = {
  id: string;
  title: string;
  mediaType: LessonMediaType;
  vimeoId: string | null;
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

function emptyLesson(moduleId: string) {
  return {
    moduleId,
    title: "",
    mediaType: LessonMediaType.VIMEO as LessonMediaType,
    vimeoId: "",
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
    if (!newModuleTitle.trim()) return;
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
    const moduleRecord = await response.json();
    if (!response.ok) return;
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
    await fetch(`/api/admin/modules/${moduleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    router.refresh();
  }

  async function addLesson() {
    const hasSource =
      newLesson.mediaType === LessonMediaType.VIMEO
        ? !!newLesson.vimeoId.trim()
        : !!newLesson.videoUrl.trim();

    if (!newLesson.moduleId || !newLesson.title || !hasSource) return;

    const response = await fetch(`/api/admin/modules/${newLesson.moduleId}/lessons`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newLesson),
    });
    const lesson = await response.json();
    if (!response.ok) {
      setError(lesson.error ?? "Unable to add lesson.");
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

  async function updateLesson(lessonId: string, data: Record<string, unknown>) {
    await fetch(`/api/admin/lessons/${lessonId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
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
        <h3 className="text-lg font-semibold">Course settings</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={course.title}
              onChange={(event) => setCourse({ ...course, title: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="slug">Slug</Label>
            <Input
              id="slug"
              value={course.slug}
              onChange={(event) => setCourse({ ...course, slug: event.target.value })}
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="objectives">Objectives</Label>
            <Textarea
              id="objectives"
              value={course.objectives ?? ""}
              onChange={(event) => setCourse({ ...course, objectives: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="estimatedMinutes">Estimated minutes</Label>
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
          </div>
          <div className="space-y-2">
            <Label htmlFor="minWatchPercent">Min watch percent</Label>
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
          </div>
          <div className="space-y-2">
            <Label htmlFor="minTotalPlayedSeconds">Min total played seconds</Label>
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
          </div>
        </div>

        <div className="space-y-3">
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox
              checked={course.published}
              onCheckedChange={(value) => setCourse({ ...course, published: value === true })}
            />
            Published
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox
              checked={course.requireAttestation}
              onCheckedChange={(value) =>
                setCourse({ ...course, requireAttestation: value === true })
              }
            />
            Require attestation
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox
              checked={course.enforceSequence}
              onCheckedChange={(value) => setCourse({ ...course, enforceSequence: value === true })}
            />
            Enforce lesson sequence
          </label>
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
        <h3 className="text-lg font-semibold">Modules & lessons</h3>
        <div className="space-y-3 rounded-lg border p-4">
          <h4 className="font-medium">Add module</h4>
          <div className="grid gap-3">
            <Input
              placeholder="Module title"
              value={newModuleTitle}
              onChange={(event) => setNewModuleTitle(event.target.value)}
            />
            <Textarea
              placeholder="Optional module text / introduction"
              value={newModuleDescription}
              onChange={(event) => setNewModuleDescription(event.target.value)}
            />
            <div className="grid gap-3 md:grid-cols-2">
              <Input
                placeholder="File URL (e.g. /files/checklist.pdf)"
                value={newModuleResourceUrl}
                onChange={(event) => setNewModuleResourceUrl(event.target.value)}
              />
              <Input
                placeholder="Download label (e.g. Download checklist)"
                value={newModuleResourceLabel}
                onChange={(event) => setNewModuleResourceLabel(event.target.value)}
              />
            </div>
            <Button type="button" className="min-h-11 w-full md:w-auto" onClick={addModule}>
              Add module
            </Button>
          </div>
        </div>

        {course.modules.map((module) => (
          <div key={module.id} className="space-y-3 rounded-lg bg-muted/30 p-4">
            <div className="space-y-3">
              <Input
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
                value={module.description ?? ""}
                placeholder="Optional module text / introduction"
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
            {module.lessons.map((lesson, index) => (
              <div key={lesson.id} className="space-y-3 rounded-lg border bg-background p-4">
                <div className="grid gap-3 md:grid-cols-2">
                  <Input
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
                    className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm"
                    value={lesson.mediaType}
                    onChange={(event) => {
                      const mediaType = event.target.value as LessonMediaType;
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
                                        mediaType,
                                        vimeoId:
                                          mediaType === LessonMediaType.VIMEO
                                            ? entry.vimeoId
                                            : null,
                                        videoUrl:
                                          mediaType === LessonMediaType.LOCAL
                                            ? entry.videoUrl
                                            : null,
                                      }
                                    : entry,
                                ),
                              }
                            : item,
                        ),
                      }));
                      void updateLesson(lesson.id, {
                        mediaType,
                        vimeoId: mediaType === LessonMediaType.VIMEO ? lesson.vimeoId : null,
                        videoUrl: mediaType === LessonMediaType.LOCAL ? lesson.videoUrl : null,
                      });
                    }}
                  >
                    <option value={LessonMediaType.VIMEO}>Vimeo</option>
                    <option value={LessonMediaType.LOCAL}>Local video URL</option>
                  </select>

                  {lesson.mediaType === LessonMediaType.VIMEO ? (
                    <Input
                      value={lesson.vimeoId ?? ""}
                      placeholder="Vimeo ID"
                      onChange={(event) =>
                        setCourse((current) => ({
                          ...current,
                          modules: current.modules.map((item) =>
                            item.id === module.id
                              ? {
                                  ...item,
                                  lessons: item.lessons.map((entry) =>
                                    entry.id === lesson.id
                                      ? { ...entry, vimeoId: event.target.value }
                                      : entry,
                                  ),
                                }
                              : item,
                          ),
                        }))
                      }
                      onBlur={() => updateLesson(lesson.id, { vimeoId: lesson.vimeoId })}
                    />
                  ) : (
                    <Input
                      value={lesson.videoUrl ?? ""}
                      placeholder="/videos/lesson.mp4 or direct URL"
                      onChange={(event) =>
                        setCourse((current) => ({
                          ...current,
                          modules: current.modules.map((item) =>
                            item.id === module.id
                              ? {
                                  ...item,
                                  lessons: item.lessons.map((entry) =>
                                    entry.id === lesson.id
                                      ? { ...entry, videoUrl: event.target.value }
                                      : entry,
                                  ),
                                }
                              : item,
                          ),
                        }))
                      }
                      onBlur={() => updateLesson(lesson.id, { videoUrl: lesson.videoUrl })}
                    />
                  )}

                  <Input
                    type="number"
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
            <div className="grid gap-3 md:grid-cols-2">
              <select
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
                placeholder="Lesson title"
                value={newLesson.title}
                onChange={(event) => setNewLesson({ ...newLesson, title: event.target.value })}
              />
              <select
                className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm"
                value={newLesson.mediaType}
                onChange={(event) =>
                  setNewLesson({
                    ...newLesson,
                    mediaType: event.target.value as LessonMediaType,
                  })
                }
              >
                <option value={LessonMediaType.VIMEO}>Vimeo</option>
                <option value={LessonMediaType.LOCAL}>Local video URL</option>
              </select>
              {newLesson.mediaType === LessonMediaType.VIMEO ? (
                <Input
                  placeholder="Vimeo video ID"
                  value={newLesson.vimeoId}
                  onChange={(event) => setNewLesson({ ...newLesson, vimeoId: event.target.value })}
                />
              ) : (
                <Input
                  placeholder="/videos/lesson.mp4 or direct URL"
                  value={newLesson.videoUrl}
                  onChange={(event) => setNewLesson({ ...newLesson, videoUrl: event.target.value })}
                />
              )}
              <Input
                type="number"
                placeholder="Duration (seconds)"
                value={newLesson.durationSeconds}
                onChange={(event) =>
                  setNewLesson({
                    ...newLesson,
                    durationSeconds: Number(event.target.value),
                  })
                }
              />
            </div>
            <Button type="button" className="min-h-11 w-full md:w-auto" onClick={addLesson}>
              Add lesson
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
