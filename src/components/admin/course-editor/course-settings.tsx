"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { raisedRequirements, requirementImpactMessage } from "@/lib/course-impact";
import { instantToZonedLocal, scheduleProblem, zonedLocalToInstant } from "@/lib/course-schedule";
import { formatAudienceCompletion } from "@/lib/recommendations";

import { sendJson } from "./api";
import { ConfirmDialog } from "./confirm-dialog";
import { CheckboxField, Hint, SaveStatus } from "./fields";
import { ImpactNotice, useCourseImpact } from "./impact-notice";
import { RolesField } from "./roles-field";
import type { CourseSettings } from "./types";
import { useAutosave } from "./use-autosave";

type Settings = CourseSettings;

function initialRoles(settings: Settings): string[] {
  return settings.targetRoles;
}

type TextKey = "title" | "slug" | "objectives";
type NumberKey = "estimatedMinutes" | "minWatchPercent" | "minTotalPlayedSeconds";
type FlagKey = "published" | "requireAttestation" | "enforceSequence" | "officerTraining";
type ScheduleKey = "publishAt" | "unpublishAt";

/** A stored instant as the datetime-local field shows it, in the district's time zone. */
function toLocal(value: string | null, timeZone: string): string {
  return value ? instantToZonedLocal(new Date(value), timeZone) : "";
}

function toDrafts(settings: Settings) {
  return {
    title: settings.title,
    slug: settings.slug,
    objectives: settings.objectives ?? "",
    estimatedMinutes: String(settings.estimatedMinutes),
    minWatchPercent: String(settings.minWatchPercent),
    minTotalPlayedSeconds:
      settings.minTotalPlayedSeconds === null ? "" : String(settings.minTotalPlayedSeconds),
  };
}

/** What a number field's text is sent as: null when blank (only allowed for the optional one). */
function toNumber(value: string): number | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : Number(trimmed);
}

/**
 * Section 1: what learners see in the course list and the rules for completing the course.
 * Like the rest of the editor it saves by itself: text and numbers when you leave the field,
 * checkboxes as soon as they're ticked.
 */
export function CourseSettingsSection({
  initial,
  lessonProblems,
  lessonsEstimate = null,
  timeZone,
  onSaved,
}: {
  initial: CourseSettings;
  /** The district's time zone (TLI_TIME_ZONE): schedule dates are entered and shown in it. */
  timeZone: string;
  /** Lessons learners couldn't complete yet (no video or duration, no text, no valid questions). */
  lessonProblems: number;
  /** The lessons' total ("4 minutes"), which learners see instead of the estimate; null if none. */
  lessonsEstimate?: string | null;
  onSaved: (settings: CourseSettings) => void;
}) {
  const router = useRouter();
  const { state, run, clear } = useAutosave();
  const savedRef = useRef<Settings>(initial);
  // The saved values again, as state, so the impact warnings below re-render when they change.
  const [saved, setSaved] = useState<Settings>(initial);
  const [roles, setRoles] = useState(() => initialRoles(initial));
  const [confirmAttestation, setConfirmAttestation] = useState(false);
  const { impact, refresh: refreshImpact } = useCourseImpact(initial.id);
  const impactMessage = impact ? requirementImpactMessage(impact) : null;
  const [drafts, setDrafts] = useState(() => toDrafts(initial));
  const [schedule, setSchedule] = useState(() => ({
    publishAt: toLocal(initial.publishAt, timeZone),
    unpublishAt: toLocal(initial.unpublishAt, timeZone),
  }));
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [flags, setFlags] = useState(() => ({
    published: initial.published,
    requireAttestation: initial.requireAttestation,
    enforceSequence: initial.enforceSequence,
    officerTraining: initial.officerTraining,
  }));

  async function save(key: string, data: Partial<Settings>) {
    const result = await run(key, () =>
      sendJson<Settings>(`/api/admin/courses/${initial.id}`, "PATCH", data),
    );
    if (!result.ok) return false;
    savedRef.current = { ...savedRef.current, ...result.data };
    setSaved(savedRef.current);
    // The server tidies the slug (and makes one from the title when it's blank): show its value.
    if ("slug" in data) setDrafts((current) => ({ ...current, slug: result.data.slug }));
    onSaved(savedRef.current);
    router.refresh();
    return true;
  }

  function saveText(key: TextKey) {
    const value = drafts[key];
    const saved = savedRef.current[key] ?? "";
    if (value === saved) return clear(key);
    void save(key, { [key]: value });
  }

  function saveNumber(key: NumberKey) {
    const value = toNumber(drafts[key]);
    if (value === savedRef.current[key]) return clear(key);
    // A blank required number is sent as NaN, so the server explains what's expected.
    void save(key, {
      [key]: value === null && key !== "minTotalPlayedSeconds" ? Number.NaN : value,
    });
  }

  async function saveSchedule(key: ScheduleKey) {
    const value = schedule[key];
    if (value === toLocal(savedRef.current[key], timeZone)) return clear(key);
    const instant = value ? zonedLocalToInstant(value, timeZone) : null;
    if (value && !instant) return setScheduleError("Enter a date and a time.");
    const next = {
      publishAt: savedRef.current.publishAt ? new Date(savedRef.current.publishAt) : null,
      unpublishAt: savedRef.current.unpublishAt ? new Date(savedRef.current.unpublishAt) : null,
      [key]: instant,
    };
    const problem = scheduleProblem(next);
    setScheduleError(problem);
    if (problem) return;
    await save(key, { [key]: instant ? instant.toISOString() : null });
  }

  async function applyFlag(key: FlagKey, value: boolean) {
    setFlags((current) => ({ ...current, [key]: value }));
    const ok = await save(key, { [key]: value });
    // Not saved: show the box as it is on the server.
    if (!ok) setFlags((current) => ({ ...current, [key]: savedRef.current[key] }));
    return ok;
  }

  function saveFlag(key: FlagKey, value: boolean) {
    // Turning attestation on adds a step for learners part-way through: say who first.
    const raises =
      key === "requireAttestation" &&
      raisedRequirements(savedRef.current, { requireAttestation: value }).length > 0;
    if (raises && impactMessage) return setConfirmAttestation(true);
    void applyFlag(key, value);
  }

  function saveRoles(next: string[]) {
    const previous = roles;
    setRoles(next);
    void save("targetRoles", { targetRoles: next }).then((ok) => {
      if (!ok) setRoles(previous);
      else void refreshImpact();
    });
  }

  /** The impact warning for a number field whose typed value raises the requirement. */
  function numberImpact(key: "minWatchPercent" | "minTotalPlayedSeconds"): string | null {
    if (!impactMessage) return null;
    const value = toNumber(drafts[key]);
    // Blank or over 100% won't save: the server explains that instead.
    if (key === "minWatchPercent" && (value === null || value > 100)) return null;
    const next =
      key === "minWatchPercent"
        ? { minWatchPercent: value ?? saved.minWatchPercent }
        : { minTotalPlayedSeconds: value };
    return raisedRequirements(saved, next).length > 0 ? impactMessage : null;
  }
  const watchImpact = numberImpact("minWatchPercent");
  const totalImpact = numberImpact("minTotalPlayedSeconds");

  function textProps(key: TextKey | NumberKey) {
    return {
      id: key,
      value: drafts[key],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDrafts((current) => ({ ...current, [key]: event.target.value })),
    };
  }

  const leaveOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
  };

  return (
    <section className="space-y-4 rounded-lg border p-4" aria-labelledby="course-settings-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id="course-settings-heading" className="text-lg font-semibold">
            1. Course settings
          </h3>
          <Hint>
            What learners see in the course list, and the rules a learner must meet to complete the
            course. Changes save by themselves when you leave a field or tick a box.
          </Hint>
        </div>
        <SaveStatus state={state} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="title">Title</Label>
          <Input
            {...textProps("title")}
            onBlur={() => saveText("title")}
            onKeyDown={leaveOnEnter}
          />
          <Hint>Shown on the dashboard, the course list and the course page.</Hint>
        </div>
        <div className="space-y-2">
          <Label htmlFor="slug">Slug</Label>
          <Input {...textProps("slug")} onBlur={() => saveText("slug")} onKeyDown={leaveOnEnter} />
          <Hint>
            The course's web address: /courses/{drafts.slug || "your-slug"}. Lowercase words joined
            by hyphens (other characters are turned into hyphens; leave it empty to make it from the
            title). Changing it breaks links that have already been shared.
          </Hint>
        </div>
        <div className="md:col-span-2">
          <RolesField
            value={roles}
            onChange={saveRoles}
            audienceText={
              impact && sameRoles(impact.targetRoles, roles)
                ? formatAudienceCompletion(roles, impact.audience)
                : null
            }
          />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="objectives">Objectives</Label>
          <Textarea {...textProps("objectives")} onBlur={() => saveText("objectives")} />
          <Hint>
            A sentence or two on what officers will be able to do afterwards. Shown at the top of
            the course page.
          </Hint>
        </div>
        <div className="space-y-2">
          <Label htmlFor="estimatedMinutes">Estimated time (minutes)</Label>
          <Input
            {...textProps("estimatedMinutes")}
            type="number"
            min={1}
            onBlur={() => saveNumber("estimatedMinutes")}
            onKeyDown={leaveOnEnter}
          />
          <Hint>
            {lessonsEstimate
              ? `Not shown: learners see ${lessonsEstimate}, the total of the lessons' lengths (video length, reading time and a few minutes per quiz). This number is used only while no lesson has a length.`
              : "Learners see this until lessons have lengths; then they see the total of those instead."}
          </Hint>
        </div>
        <div className="space-y-2">
          <Label htmlFor="minWatchPercent">Watch requirement per lesson (%)</Label>
          <Input
            {...textProps("minWatchPercent")}
            type="number"
            min={1}
            max={100}
            onBlur={() => saveNumber("minWatchPercent")}
            onKeyDown={leaveOnEnter}
            aria-describedby={watchImpact ? "minWatchPercent-impact" : undefined}
          />
          <ImpactNotice id="minWatchPercent-impact" message={watchImpact} />
          <Hint>
            How much of each required lesson a learner must actually play to complete it. With 90, a
            10-minute video counts as watched after 9 minutes of playback. Learners can't skip ahead
            past what they've watched.
          </Hint>
        </div>
        <div className="space-y-2">
          <Label htmlFor="minTotalPlayedSeconds">
            Minimum total watch time (seconds, optional)
          </Label>
          <Input
            {...textProps("minTotalPlayedSeconds")}
            type="number"
            min={0}
            onBlur={() => saveNumber("minTotalPlayedSeconds")}
            onKeyDown={leaveOnEnter}
            aria-describedby={totalImpact ? "minTotalPlayedSeconds-impact" : undefined}
          />
          <ImpactNotice id="minTotalPlayedSeconds-impact" message={totalImpact} />
          <Hint>
            An extra rule on top of the per-lesson requirement: total playback across all lessons
            (for 30 minutes enter 1800). Leave empty to rely on the per-lesson requirement alone.
          </Hint>
        </div>
      </div>

      <div className="space-y-3">
        <CheckboxField
          checked={flags.published}
          onCheckedChange={(published) => saveFlag("published", published)}
          label="Published"
          hint={
            <>
              Learners only see published courses. Leave this off while you build the course, and
              publish once every lesson is ready (a video and its duration, the reading's text, or
              the quiz's questions). Ticking it publishes the course straight away; until then, use
              Preview to see it as a learner would.
              {lessonProblems > 0 ? (
                <span className="mt-1 block font-medium text-destructive">
                  {lessonProblems === 1
                    ? "1 lesson isn't ready (see the warning on it): learners couldn't complete it."
                    : `${lessonProblems} lessons aren't ready (see the warnings on them): learners couldn't complete them.`}
                </span>
              ) : null}
            </>
          }
        />
        <fieldset className="space-y-2 pl-7" aria-describedby="schedule-hint">
          <legend className="text-sm font-medium">Schedule (optional)</legend>
          <div className="grid gap-3 md:grid-cols-2">
            {(
              [
                ["publishAt", "Publish on"],
                ["unpublishAt", "Unpublish on"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="space-y-1">
                <Label htmlFor={key}>{label}</Label>
                <Input
                  id={key}
                  type="datetime-local"
                  value={schedule[key]}
                  onChange={(event) =>
                    setSchedule((current) => ({ ...current, [key]: event.target.value }))
                  }
                  onBlur={() => void saveSchedule(key)}
                  onKeyDown={leaveOnEnter}
                  aria-invalid={scheduleError ? true : undefined}
                />
              </div>
            ))}
          </div>
          {scheduleError ? (
            <p role="alert" className="text-sm text-destructive">
              {scheduleError}
            </p>
          ) : null}
          <p id="schedule-hint" className="text-xs leading-relaxed text-muted-foreground">
            Times are in {timeZone}. The course is published, or unpublished, within the hour after
            the time you set, and the date is then cleared; each change is recorded in the audit
            log. A course without lessons isn't published until it has one. Clear a field to cancel
            that change. You can still tick or untick Published by hand at any time.
          </p>
        </fieldset>
        <CheckboxField
          checked={flags.requireAttestation}
          onCheckedChange={(value) => saveFlag("requireAttestation", value)}
          label="Require attestation"
          hint={
            <>
              After watching, learners must confirm they completed the training and understand their
              role before the course counts as complete. Learners who already completed the course
              keep their completion if you turn this on.
            </>
          }
        />
        <CheckboxField
          checked={flags.enforceSequence}
          onCheckedChange={(value) => saveFlag("enforceSequence", value)}
          label="Enforce lesson sequence"
          hint="Learners take lessons in the order shown below: each lesson unlocks once every required lesson before it meets the watch requirement. Optional lessons never hold anything back, and lessons a learner has already started stay open."
        />
        <CheckboxField
          checked={flags.officerTraining}
          onCheckedChange={(value) => saveFlag("officerTraining", value)}
          label="Counts towards officer training"
          hint="Completions count for the learner's club in the training round they fall in, on the Clubs report (Distinguished Club Program goal 9: four of seven club officers trained per round). Learners who finished it in an earlier round can start it again to count for the current round."
        />
      </div>
      <ConfirmDialog
        open={confirmAttestation}
        onOpenChange={setConfirmAttestation}
        title="Require attestation?"
        confirmLabel="Turn on attestation"
        busyLabel="Saving…"
        onConfirm={async () =>
          (await applyFlag("requireAttestation", true))
            ? null
            : "Couldn't save the change. Check the status at the top of this section."
        }
      >
        <p>Learners will have to sign the attestation before the course counts as complete.</p>
        <p>{impactMessage}</p>
      </ConfirmDialog>
    </section>
  );
}

function sameRoles(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((role) => b.includes(role));
}
