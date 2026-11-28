"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import type { TimelineEntry } from "@/lib/club-notes";

/**
 * A club's follow-up history (notes, reminders and visits, every round, newest first), collapsed
 * by default to a count and the latest entry. Admins and the club's leaders add short notes here;
 * authors (and admins) delete theirs. Visits are recorded on the leader page; with
 * `visitsEndpoint` their authors can mark the report sent or delete them here. Notes are shown as
 * plain text.
 */
export function ClubNotes({
  clubLabel,
  clubNumber,
  roundId,
  endpoint,
  visitsEndpoint,
  entries,
  maxLength,
  shown,
}: {
  clubLabel: string;
  clubNumber: string;
  roundId: string;
  /** "/api/admin/clubs/notes" or "/api/leader/clubs/notes". */
  endpoint: string;
  /** "/api/leader/clubs/visits": where visits are updated and deleted; absent, they're read-only. */
  visitsEndpoint?: string;
  entries: TimelineEntry[];
  maxLength: number;
  /** How many entries show before "Show all". */
  shown: number;
}) {
  const router = useRouter();
  const fieldId = useId();
  const countId = useId();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const latest = entries[0];
  const notes = entries.filter((entry) => entry.kind === "note").length;
  const visits = entries.filter((entry) => entry.kind === "visit").length;
  const heading = visits ? "Notes and visits" : "Notes";
  const count = notes + visits;
  const visible = showAll ? entries : entries.slice(0, shown);

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubNumber, roundId, body }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setBody("");
        setStatus("Note added.");
        router.refresh();
      } else {
        setError(result.error ?? "Unable to save the note.");
      }
    } catch {
      setError("Unable to save the note. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(entry: TimelineEntry) {
    const what = entry.kind === "visit" ? "visit" : "note";
    if (!window.confirm(`Delete this ${what}? This can't be undone.`)) return;
    await change(
      entry,
      "DELETE",
      { id: entry.id, roundId },
      `${what[0].toUpperCase()}${what.slice(1)} deleted.`,
    );
  }

  async function markReported(entry: TimelineEntry) {
    await change(
      entry,
      "PATCH",
      { id: entry.id, roundId, reportSent: true },
      "Visit marked as reported.",
    );
  }

  async function change(
    entry: TimelineEntry,
    method: "DELETE" | "PATCH",
    payload: Record<string, unknown>,
    done: string,
  ) {
    const target = entry.kind === "visit" ? visitsEndpoint : endpoint;
    const what = entry.kind === "visit" ? "visit" : "note";
    if (!target) return;
    setError(null);
    setStatus(null);
    try {
      const response = await fetch(target, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setStatus(done);
        router.refresh();
      } else {
        setError(result.error ?? `Unable to change the ${what}.`);
      }
    } catch {
      setError(`Unable to change the ${what}. Check your connection and try again.`);
    }
  }

  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">
        <span className="font-medium">
          {heading}
          {count ? ` (${count})` : ""}
          <span className="sr-only"> for {clubLabel}</span>
        </span>
        {latest ? (
          <span className="block truncate text-xs text-muted-foreground">
            {latest.kind === "note" ? `“${latest.text.split("\n")[0]}”` : latest.text} ·{" "}
            {latest.author}, {latest.dateLabel}
          </span>
        ) : (
          <span className="block text-xs text-muted-foreground">
            None yet. Leave one so other leaders know what's been done.
          </span>
        )}
      </summary>

      <form onSubmit={add} className="mt-3 space-y-2">
        <label htmlFor={fieldId} className="text-xs font-medium">
          Add a note for the club's leaders
        </label>
        <textarea
          id={fieldId}
          value={body}
          maxLength={maxLength}
          rows={2}
          required
          aria-describedby={countId}
          placeholder="AD called Tuesday, President away until the 10th"
          onChange={(event) => setBody(event.target.value)}
          className="w-full rounded-lg border border-input bg-transparent p-2 text-base md:text-sm"
        />
        <div className="flex items-center justify-between gap-2">
          <span id={countId} className="text-xs text-muted-foreground">
            {body.length}/{maxLength} · Seen by admins and this club's leaders, never by officers.
          </span>
          <Button
            type="submit"
            size="sm"
            className="min-h-11 sm:min-h-8"
            disabled={busy || !body.trim()}
          >
            {busy ? "Saving…" : "Add note"}
          </Button>
        </div>
      </form>

      <p role="status" aria-live="polite" className="mt-2 text-xs font-medium">
        {status}
      </p>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      ) : null}

      {entries.length ? (
        <ol className="mt-3 space-y-2" aria-label={`Follow-up history for ${clubLabel}`}>
          {visible.map((entry) => (
            <li key={`${entry.kind}-${entry.id}`} className="rounded-md bg-muted/50 p-2">
              <p
                className={
                  entry.kind === "note"
                    ? "whitespace-pre-line break-words"
                    : entry.kind === "visit"
                      ? "font-medium"
                      : "text-muted-foreground"
                }
              >
                {entry.text}
              </p>
              {entry.detail ? (
                <p className="mt-1 whitespace-pre-line break-words">{entry.detail}</p>
              ) : null}
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span>
                  {entry.author} · <time dateTime={entry.at}>{entry.dateLabel}</time>
                  {entry.roundName ? ` · ${entry.roundName}` : ""}
                </span>
                {entry.canDelete &&
                entry.kind === "visit" &&
                !entry.reportSent &&
                visitsEndpoint ? (
                  <button
                    type="button"
                    className="min-h-8 font-medium text-primary underline-offset-4 hover:underline"
                    onClick={() => markReported(entry)}
                  >
                    Mark report sent<span className="sr-only"> for this visit</span>
                  </button>
                ) : null}
                {entry.canDelete && (entry.kind === "note" || visitsEndpoint) ? (
                  <button
                    type="button"
                    className="min-h-8 font-medium text-destructive underline-offset-4 hover:underline"
                    onClick={() => remove(entry)}
                  >
                    Delete
                    <span className="sr-only">
                      {" "}
                      {entry.kind === "visit" ? "visit" : "note"} from {entry.dateLabel}
                    </span>
                  </button>
                ) : null}
              </p>
            </li>
          ))}
        </ol>
      ) : null}
      {entries.length > shown ? (
        <button
          type="button"
          className="mt-2 min-h-8 text-xs font-medium text-primary underline-offset-4 hover:underline"
          aria-expanded={showAll}
          onClick={() => setShowAll((value) => !value)}
        >
          {showAll ? "Show fewer" : `Show all ${entries.length}`}
        </button>
      ) : null}
    </details>
  );
}
