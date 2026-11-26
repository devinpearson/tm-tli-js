/**
 * Rules for the course editor: durations typed as m:ss, the Vimeo oEmbed answer, ordering
 * modules and lessons, and the wording of delete confirmations and audit entries. Nothing here
 * imports Prisma: the few database reads at the end take the client (or transaction) they run
 * on, so the rest is unit-tested without DATABASE_URL (course-editing.test.ts).
 */

import type { Prisma } from "@prisma/client";

// --- Durations -----------------------------------------------------------------------------

/** Longest duration accepted: 24 hours. Anything longer is a typo. */
export const MAX_DURATION_SECONDS = 24 * 60 * 60;

/**
 * Reads a duration typed by an admin. Accepts seconds ("270"), minutes and seconds ("4:30") or
 * hours, minutes and seconds ("1:02:03"). Returns whole seconds, or null when the text isn't a
 * duration (blank, letters, "4:75", more than 24 hours).
 */
export function parseDurationInput(input: string): number | null {
  const value = input.trim();
  if (!value) return null;

  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return seconds <= MAX_DURATION_SECONDS ? seconds : null;
  }

  const parts = value.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  if (!parts.every((part) => /^\d+$/.test(part))) return null;

  const numbers = parts.map(Number);
  const [seconds] = numbers.slice(-1);
  const [minutes] = numbers.slice(-2, -1);
  const hours = numbers.length === 3 ? numbers[0] : 0;
  // After the first part, minutes and seconds are clock-style: 0 to 59.
  if (seconds > 59) return null;
  if (numbers.length === 3 && minutes > 59) return null;

  const total = hours * 3600 + minutes * 60 + seconds;
  return total <= MAX_DURATION_SECONDS ? total : null;
}

/** Shows seconds the way admins type them: "4:30", "0:45", "1:02:03". */
export function formatDurationInput(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.round(totalSeconds)) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${ss}`;
  return `${minutes}:${ss}`;
}

/** What to show when a typed duration can't be read. */
export const DURATION_INPUT_ERROR =
  "Enter the duration as minutes and seconds (4:30) or as seconds (270).";

/**
 * A length reported by a video (player API, MP4 metadata or oEmbed) as whole seconds, or null
 * when it isn't a usable length: missing, zero, Infinity (live streams) or longer than 24 hours.
 */
export function normalizeMediaDuration(raw: unknown): number | null {
  const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const seconds = Math.round(value);
  if (seconds < 1 || seconds > MAX_DURATION_SECONDS) return null;
  return seconds;
}

// --- Vimeo oEmbed ---------------------------------------------------------------------------

/** A Vimeo video ID: the number in its link (the player takes it as a number). */
const VIMEO_ID = /^\d{1,12}$/;

export function isVimeoId(value: string): boolean {
  return VIMEO_ID.test(value.trim());
}

/** The oEmbed address that describes a Vimeo video, or null when the ID isn't a Vimeo ID. */
export function vimeoOEmbedUrl(vimeoId: string): string | null {
  const id = vimeoId.trim();
  if (!isVimeoId(id)) return null;
  const videoUrl = `https://vimeo.com/${id}`;
  return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(videoUrl)}`;
}

/** The duration in Vimeo's oEmbed answer, or null when it has none. */
export function parseVimeoOEmbed(body: unknown): number | null {
  if (!body || typeof body !== "object") return null;
  return normalizeMediaDuration((body as { duration?: unknown }).duration);
}

// --- Ordering -------------------------------------------------------------------------------

/** The list with the item at `from` moved to `to`. Out-of-range indexes leave it unchanged. */
export function moveIndex<T>(items: readonly T[], from: number, to: number): T[] {
  const copy = [...items];
  if (from < 0 || from >= copy.length || to < 0 || to >= copy.length || from === to) return copy;
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved);
  return copy;
}

/** The list with the item whose id is `id` moved one place up or down. */
export function moveById<T extends { id: string }>(
  items: readonly T[],
  id: string,
  direction: "up" | "down",
): T[] {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return [...items];
  return moveIndex(items, index, direction === "up" ? index - 1 : index + 1);
}

/** The list reordered to match `ids`; items not named keep their order at the end. */
export function applyOrder<T extends { id: string }>(items: readonly T[], ids: readonly string[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered = ids.flatMap((id) => {
    const item = byId.get(id);
    byId.delete(id);
    return item ? [item] : [];
  });
  return [...ordered, ...byId.values()];
}

/**
 * True when `requested` names every one of `existing` exactly once, and nothing else. A reorder
 * is refused otherwise: another tab added or removed an item, and saving would scramble it.
 */
export function isSameIdSet(existing: readonly string[], requested: readonly string[]): boolean {
  if (existing.length !== requested.length) return false;
  const wanted = new Set(requested);
  if (wanted.size !== requested.length) return false;
  return existing.every((id) => wanted.has(id));
}

export const REORDER_CONFLICT_MESSAGE =
  "The list changed since this page was opened (perhaps in another tab). Reload the page and try again.";

// --- Delete confirmations and audit entries -------------------------------------------------

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export type CourseImpact = {
  /** Learners with progress in the course (opened it at least once). */
  enrolled: number;
  /** Of those, how many have completed it now. */
  completed: number;
  /** Completion records (certificates) on file for the course, across retakes. */
  completionRecords: number;
  /** Whether completions count towards club officer training rounds. */
  officerTraining?: boolean;
};

/** What deleting a course does, in the words of the confirmation dialog. */
export function courseDeleteImpact(impact: CourseImpact): string[] {
  const lines: string[] = [];
  if (impact.enrolled === 0) {
    lines.push("No learners have started it.");
  } else {
    lines.push(
      `${plural(impact.enrolled, "learner is", "learners are")} enrolled${
        impact.completed > 0 ? `, ${impact.completed} of them completed it` : ""
      }. Their progress in this course is deleted.`,
    );
  }
  if (impact.completionRecords > 0) {
    lines.push(
      `${plural(impact.completionRecords, "completion record")} and ${
        impact.completionRecords === 1 ? "its certificate stay" : "their certificates stay"
      } on record under the course title, so certificates can still be verified.`,
    );
    if (impact.officerTraining) {
      lines.push(
        "This course counts towards officer training: once it's deleted, its completions no longer count for clubs in training rounds.",
      );
    }
  }
  return lines;
}

/** What deleting a module does, for its confirmation dialog. */
export function moduleDeleteImpact(input: { lessons: number; learners: number }): string {
  const lessons =
    input.lessons === 0
      ? "It has no lessons."
      : input.lessons === 1
        ? "Its lesson goes too."
        : `Its ${input.lessons} lessons go too.`;
  const learners =
    input.learners === 0
      ? ""
      : ` ${plural(input.learners, "learner has", "learners have")} progress on these lessons, which is deleted.`;
  return `${lessons}${learners}`;
}

/** What deleting a lesson does, for its confirmation dialog. */
export function lessonDeleteImpact(input: { learners: number }): string {
  return input.learners === 0
    ? "No learner has watched it yet."
    : `${plural(input.learners, "learner has", "learners have")} progress on it, which is deleted.`;
}

/** Audit action names for editor deletions (not listed in src/lib/audit.ts's AUDIT_ACTIONS). */
export const EDITOR_AUDIT_ACTIONS = {
  courseDelete: "course.delete",
  moduleDelete: "module.delete",
} as const;

export function courseDeleteSummary(input: { title: string } & CourseImpact): string {
  const kept =
    input.completionRecords > 0
      ? ` ${plural(input.completionRecords, "completion record")} kept.`
      : "";
  return `Deleted course "${input.title}" (${plural(input.enrolled, "learner")} enrolled, ${input.completed} completed).${kept}`;
}

export function moduleDeleteSummary(input: {
  courseTitle: string;
  moduleTitle: string;
  lessons: number;
  learners: number;
}): string {
  return `Deleted module "${input.moduleTitle}" from "${input.courseTitle}" (${plural(input.lessons, "lesson")}, progress of ${plural(input.learners, "learner")}).`;
}

type EditorAuditAction = (typeof EDITOR_AUDIT_ACTIONS)[keyof typeof EDITOR_AUDIT_ACTIONS];

/** An audit entry for an editor deletion, in the shape src/lib/audit.ts writes. */
export function editorAuditData(input: {
  actor: { id: string; name: string | null; email: string };
  action: EditorAuditAction;
  courseId: string;
  summary: string;
}): Prisma.AuditLogUncheckedCreateInput {
  return {
    actorId: input.actor.id,
    // As personLabel in src/lib/audit.ts, which can't be imported here: the editor's client
    // components use this module, and audit.ts reaches Prisma.
    actorName: input.actor.name?.trim()
      ? `${input.actor.name.trim()} <${input.actor.email}>`
      : input.actor.email,
    action: input.action,
    targetUserId: null,
    courseId: input.courseId,
    summary: input.summary,
  };
}

// --- Reads for the confirmations (run on the caller's client or transaction) ---------------

type Db = Prisma.TransactionClient;

/** Learners enrolled in, and completions of, a course: what deleting it affects. */
export async function loadCourseImpact(db: Db, courseId: string): Promise<CourseImpact> {
  // One after another: inside an interactive transaction there is a single connection.
  const enrolled = await db.courseProgress.count({ where: { courseId } });
  const completed = await db.courseProgress.count({
    where: { courseId, completedAt: { not: null } },
  });
  const completionRecords = await db.courseCompletion.count({ where: { courseId } });
  return { enrolled, completed, completionRecords };
}

/** How many different learners have progress on any of a module's lessons. */
export async function countModuleLearners(db: Db, moduleId: string): Promise<number> {
  const rows = await db.lessonProgress.findMany({
    where: { lesson: { moduleId } },
    distinct: ["userId"],
    select: { userId: true },
  });
  return rows.length;
}
