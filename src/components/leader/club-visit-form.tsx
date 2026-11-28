"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * "Record a visit" on a club's card on the leader page (backlog 8.3): the day, whether the Club
 * Visit Report went to Toastmasters, and an optional note on what the visitor found. The visit
 * then shows in the club's history beside notes.
 */
export function ClubVisitForm({
  clubLabel,
  clubNumber,
  roundId,
  endpoint,
  today,
  maxLength,
}: {
  clubLabel: string;
  clubNumber: string;
  /** The training round the page shows, for the scope check. */
  roundId: string;
  /** "/api/leader/clubs/visits". */
  endpoint: string;
  /** "YYYY-MM-DD" in the district's time zone: the default day and the latest allowed. */
  today: string;
  maxLength: number;
}) {
  const router = useRouter();
  const id = useId();
  const [visitedOn, setVisitedOn] = useState(today);
  const [reportSent, setReportSent] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubNumber, roundId, visitedOn, reportSent, note }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setNote("");
        setReportSent(false);
        setVisitedOn(today);
        setOpen(false);
        setStatus("Visit recorded.");
        router.refresh();
      } else {
        setError(result.error ?? "Unable to save the visit.");
      }
    } catch {
      setError("Unable to save the visit. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {open ? (
        <form onSubmit={save} className="space-y-3 rounded-lg border p-3 text-sm">
          <p className="font-medium">
            Record a visit<span className="sr-only"> to {clubLabel}</span>
          </p>
          <div className="space-y-1">
            <label htmlFor={`${id}-date`} className="text-xs font-medium">
              Day of the visit
            </label>
            <input
              id={`${id}-date`}
              type="date"
              required
              value={visitedOn}
              max={today}
              onChange={(event) => setVisitedOn(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:w-auto md:text-sm"
            />
          </div>
          <label htmlFor={`${id}-sent`} className="flex min-h-11 items-center gap-2">
            <input
              id={`${id}-sent`}
              type="checkbox"
              checked={reportSent}
              onChange={(event) => setReportSent(event.target.checked)}
              className="size-4"
            />
            The Club Visit Report has been sent to Toastmasters
          </label>
          <div className="space-y-1">
            <label htmlFor={`${id}-note`} className="text-xs font-medium">
              What you found (optional)
            </label>
            <textarea
              id={`${id}-note`}
              value={note}
              maxLength={maxLength}
              rows={2}
              placeholder="President new, VPE unreachable"
              onChange={(event) => setNote(event.target.value)}
              className="w-full rounded-lg border border-input bg-transparent p-2 text-base md:text-sm"
            />
            <p className="text-xs text-muted-foreground">
              {note.length}/{maxLength} · Seen by admins and this club's leaders, never by officers.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" className="min-h-11" disabled={busy || !visitedOn}>
              {busy ? "Saving…" : "Save visit"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full md:w-auto"
          onClick={() => {
            setStatus(null);
            setOpen(true);
          }}
        >
          Record a visit<span className="sr-only"> to {clubLabel}</span>
        </Button>
      )}
      <p role="status" aria-live="polite" className="text-xs font-medium">
        {status}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
