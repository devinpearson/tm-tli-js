"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type RoundRow = {
  id: string;
  name: string;
  /** "YYYY-MM-DD" */
  startsOn: string;
  endsOn: string;
  status: "current" | "upcoming" | "past";
  /** "Result saved 28 Feb 2027, 18:02 by Ann Admin <ann@…>", or null when none is saved. */
  latestResult?: string | null;
};

type RoundDraft = Pick<RoundRow, "name" | "startsOn" | "endsOn">;

const EMPTY_DRAFT: RoundDraft = { name: "", startsOn: "", endsOn: "" };

const STATUS_LABELS: Record<RoundRow["status"], string> = {
  current: "Current",
  upcoming: "Upcoming",
  past: "Past",
};

function formatDay(value: string) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

async function sendRound(url: string, method: "POST" | "PATCH", draft: RoundDraft) {
  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    if (response.ok) return null;
    const result = await response.json().catch(() => ({}));
    return (result.error as string | undefined) ?? "Unable to save the round.";
  } catch {
    return "Unable to save the round. Check your connection and try again.";
  }
}

function RoundFields({
  idPrefix,
  draft,
  onChange,
}: {
  idPrefix: string;
  draft: RoundDraft;
  onChange: (draft: RoundDraft) => void;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input
          id={`${idPrefix}-name`}
          value={draft.name}
          placeholder="July–August 2026"
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-starts`}>First day</Label>
        <Input
          id={`${idPrefix}-starts`}
          type="date"
          value={draft.startsOn}
          onChange={(event) => onChange({ ...draft, startsOn: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-ends`}>Last day (included)</Label>
        <Input
          id={`${idPrefix}-ends`}
          type="date"
          value={draft.endsOn}
          onChange={(event) => onChange({ ...draft, endsOn: event.target.value })}
        />
      </div>
    </div>
  );
}

function RoundCard({ round }: { round: RoundRow }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [draft, setDraft] = useState<RoundDraft>(round);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  async function saveResult() {
    setSaving(true);
    setError(null);
    setSaved(null);
    try {
      const response = await fetch(`/api/admin/rounds/${round.id}/snapshots`, { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to save the round result.");
        return;
      }
      setSaved(
        `Saved: ${result.summary.clubsMeetingGoal} of ${result.summary.clubs} clubs with 4 or more officers trained.`,
      );
      router.refresh();
    } catch {
      setError("Unable to save the round result. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    setBusy(true);
    const problem = await sendRound(`/api/admin/rounds/${round.id}`, "PATCH", draft);
    setBusy(false);
    setError(problem);
    if (!problem) {
      setEditing(false);
      router.refresh();
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/rounds/${round.id}`, { method: "DELETE" });
      if (!response.ok && response.status !== 404) {
        const result = await response.json().catch(() => ({}));
        setError(result.error ?? "Unable to delete the round.");
        return;
      }
      router.refresh();
    } catch {
      setError("Unable to delete the round. Check your connection and try again.");
    } finally {
      setBusy(false);
      setConfirmingDelete(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">{round.name}</CardTitle>
          <Badge variant={round.status === "current" ? "default" : "secondary"}>
            {STATUS_LABELS[round.status]}
          </Badge>
        </div>
        <CardDescription>
          {formatDay(round.startsOn)} to {formatDay(round.endsOn)}
          {round.latestResult ? <span className="block">{round.latestResult}</span> : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {editing ? <RoundFields idPrefix={round.id} draft={draft} onChange={setDraft} /> : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {saved ? (
          <p role="status" className="text-sm text-muted-foreground">
            {saved}
          </p>
        ) : null}
        {confirmingDelete ? (
          <div className="space-y-2 rounded-lg border border-destructive/40 p-3 text-sm">
            <p>
              Delete “{round.name}”? Completions aren't deleted, but they will no longer count for a
              round on the Clubs report.
            </p>
            <div className="flex flex-col gap-2 md:flex-row">
              <Button
                type="button"
                variant="destructive"
                className="min-h-11"
                disabled={busy}
                onClick={remove}
              >
                {busy ? "Deleting..." : "Yes, delete it"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => setConfirmingDelete(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2 md:flex-row">
            {editing ? (
              <>
                <Button type="button" className="min-h-11" disabled={busy} onClick={save}>
                  {busy ? "Saving..." : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => {
                    setDraft(round);
                    setError(null);
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => setEditing(true)}
                >
                  Edit
                </Button>
                {round.status !== "upcoming" ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={saving}
                      onClick={saveResult}
                    >
                      {saving ? "Saving result..." : "Save round result"}
                    </Button>
                    <ButtonLink href={`/admin/rounds/${round.id}/summary`} variant="outline">
                      One-page summary
                    </ButtonLink>
                  </>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 text-destructive"
                  onClick={() => setConfirmingDelete(true)}
                >
                  Delete
                </Button>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function RoundsAdmin({ rounds }: { rounds: RoundRow[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<RoundDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    const problem = await sendRound("/api/admin/rounds", "POST", draft);
    setBusy(false);
    setError(problem);
    if (!problem) {
      setDraft(EMPTY_DRAFT);
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Add a round</CardTitle>
          <CardDescription>
            Use the dates the district sets for the training period. The last day is included.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <RoundFields idPrefix="new-round" draft={draft} onChange={setDraft} />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            type="button"
            className="min-h-11 w-full md:w-auto"
            disabled={busy}
            onClick={create}
          >
            {busy ? "Adding..." : "Add round"}
          </Button>
        </CardContent>
      </Card>

      {rounds.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No rounds yet. Until you add one, the Clubs report has nothing to show and learners can't
          retake officer training.
        </p>
      ) : (
        <div className="space-y-3">
          {rounds.map((round) => (
            <RoundCard
              key={`${round.id}-${round.name}-${round.startsOn}-${round.endsOn}`}
              round={round}
            />
          ))}
        </div>
      )}
    </div>
  );
}
