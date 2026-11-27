/**
 * Scheduled publishing: a course can be given a "Publish on" and an "Unpublish on" date and time,
 * entered and shown in the district's time zone (TLI_TIME_ZONE, getTimeZone in
 * src/lib/training-rounds.ts). The hourly job (src/app/api/cron/publish) asks
 * scheduledPublishChanges what is due, applies it, clears the dates it applied and audits each.
 *
 * Everything here is pure (course-schedule.test.ts) and safe in the browser: the course editor
 * uses the time-zone helpers to show and read its date fields.
 */

// --- Time zones ------------------------------------------------------------------------------

const LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** The parts of an instant's wall-clock time in a time zone. */
function zonedParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

/** How far ahead of UTC the time zone's clocks are at `instant`, in milliseconds. */
function offsetAt(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The instant a wall-clock time ("2026-12-01T09:00", the value of an `<input type="datetime-local">`)
 * means in a time zone, or null when the text isn't a date and time. A time skipped by a
 * daylight-saving change is read with the offset from before the change.
 */
export function zonedLocalToInstant(local: string, timeZone: string): Date | null {
  const match = LOCAL_PATTERN.exec(local.trim());
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(guess);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }
  const first = guess - offsetAt(new Date(guess), timeZone);
  const second = guess - offsetAt(new Date(first), timeZone);
  return new Date(second);
}

/** The wall-clock time of an instant in a time zone, as a datetime-local value. */
export function instantToZonedLocal(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** "1 Dec 09:00" in the time zone, with the year when it isn't `now`'s ("1 Dec 2027, 09:00"). */
export function formatScheduleTime(
  instant: Date,
  timeZone: string,
  now: Date = new Date(),
): string {
  const sameYear = zonedParts(instant, timeZone).year === zonedParts(now, timeZone).year;
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(instant);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
  return sameYear ? `${day} ${time}` : `${day}, ${time}`;
}

// --- Validation ------------------------------------------------------------------------------

export type Schedule = { publishAt: Date | null; unpublishAt: Date | null };

/** Why a schedule can't be saved, or null when it can. */
export function scheduleProblem(schedule: Schedule): string | null {
  if (
    schedule.publishAt &&
    schedule.unpublishAt &&
    schedule.unpublishAt.getTime() <= schedule.publishAt.getTime()
  ) {
    return "The unpublish date must be after the publish date.";
  }
  return null;
}

// --- What is due -----------------------------------------------------------------------------

export type ScheduledCourse = Schedule & {
  id: string;
  title: string;
  published: boolean;
  /** Lessons in the course: a course without any isn't published by the schedule. */
  lessonCount: number;
};

export type ScheduledChange = {
  courseId: string;
  title: string;
  /**
   * - publish / unpublish: change `published`;
   * - clear: the course is already as the schedule wants, only the due dates are cleared;
   * - blocked: publishing is due but the course has no lessons; nothing changes and the date is
   *   kept, so the next run tries again once a lesson is added.
   */
  action: "publish" | "unpublish" | "clear" | "blocked";
  /** Which dates to clear (the ones that were due and applied). */
  clearPublishAt: boolean;
  clearUnpublishAt: boolean;
};

/** Why a course can't be published by the schedule, or null when it can. */
export function schedulePublishBlock(course: Pick<ScheduledCourse, "lessonCount">): string | null {
  return course.lessonCount > 0 ? null : "The course has no lessons yet.";
}

/**
 * The changes due at `now`, one per course with a due date. When both dates have passed (the job
 * didn't run in between), the later one wins and both are cleared.
 */
export function scheduledPublishChanges(
  courses: ScheduledCourse[],
  now: Date = new Date(),
): ScheduledChange[] {
  const changes: ScheduledChange[] = [];
  for (const course of courses) {
    const publishDue = course.publishAt !== null && course.publishAt.getTime() <= now.getTime();
    const unpublishDue =
      course.unpublishAt !== null && course.unpublishAt.getTime() <= now.getTime();
    if (!publishDue && !unpublishDue) continue;

    let wantPublished: boolean;
    if (publishDue && unpublishDue) {
      wantPublished = (course.publishAt as Date).getTime() > (course.unpublishAt as Date).getTime();
    } else {
      wantPublished = publishDue;
    }

    let action: ScheduledChange["action"];
    if (wantPublished === course.published) action = "clear";
    else if (wantPublished) action = schedulePublishBlock(course) ? "blocked" : "publish";
    else action = "unpublish";

    changes.push({
      courseId: course.id,
      title: course.title,
      action,
      clearPublishAt: publishDue && action !== "blocked",
      clearUnpublishAt: unpublishDue && action !== "blocked",
    });
  }
  return changes;
}

export function scheduledChangeSummary(
  change: Pick<ScheduledChange, "action" | "title">,
  dueAt: Date,
  timeZone: string,
): string {
  const when = `${formatScheduleTime(dueAt, timeZone, dueAt)} ${timeZone}`;
  return change.action === "publish"
    ? `Published "${change.title}" as scheduled for ${when}.`
    : `Unpublished "${change.title}" as scheduled for ${when}.`;
}

// --- Labels for the course list ---------------------------------------------------------------

/**
 * "Publishes 1 Dec 09:00", "Unpublishes 28 Feb 23:59", or "Publishing was due 1 Dec 09:00" when
 * the time has passed and the course is still unpublished (the job hasn't run yet, or the course
 * has no lessons).
 */
export function scheduleLabels(
  course: Schedule & { published: boolean },
  timeZone: string,
  now: Date = new Date(),
): string[] {
  const labels: string[] = [];
  if (course.publishAt) {
    const when = formatScheduleTime(course.publishAt, timeZone, now);
    labels.push(
      course.publishAt.getTime() <= now.getTime() && !course.published
        ? `Publishing was due ${when}`
        : `Publishes ${when}`,
    );
  }
  if (course.unpublishAt) {
    labels.push(`Unpublishes ${formatScheduleTime(course.unpublishAt, timeZone, now)}`);
  }
  return labels;
}
