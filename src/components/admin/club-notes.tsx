"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import type { TimelineEntry } from "@/lib/club-notes";

/**
 * A club's follow-up history (notes and reminders, every round, newest first), collapsed by
 * default to a count and the latest entry. Admins and the club's leaders add short notes here;
 * authors (and admins) delete theirs. Notes are shown as plain text.
 */
export function ClubNotes({
  clubLabel,
  clubNumber,
  roundId,
  endpoint,
  entries,
  maxLength,
  shown,
}: {
  clubLabel: string;
  clubNumber: string;
  roundId: string;
  /** "/api/admin/clubs/notes" or "/api/leader/clubs/notes". */
  endpoint: string;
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
    if (!window.confirm("Delete this note? This can't be undone.")) return;
    setError(null);
    setStatus(null);
    try {
      const response = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id, roundId }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setStatus("Note deleted.");
        router.refresh();
      } else {
        setError(result.error ?? "Unable to delete the note.");
      }
    } catch {
      setError("Unable to delete the note. Check your connection and try again.");
    }
  }

  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">
        <span className="font-medium">
          Notes{notes ? ` (${notes})` : ""}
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
                    : "text-muted-foreground"
                }
              >
                {entry.text}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span>
                  {entry.author} · <time dateTime={entry.at}>{entry.dateLabel}</time>
                  {entry.roundName ? ` · ${entry.roundName}` : ""}
                </span>
                {entry.canDelete ? (
                  <button
                    type="button"
                    className="min-h-8 font-medium text-destructive underline-offset-4 hover:underline"
                    onClick={() => remove(entry)}
                  >
                    Delete<span className="sr-only"> note from {entry.dateLabel}</span>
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
