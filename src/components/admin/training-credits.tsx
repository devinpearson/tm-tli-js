"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type TrainingCreditItem = {
  id: string;
  roundName: string;
  officerRole: string;
  club: string;
  reason: string;
  /** "Added by Ann Admin on 27 Nov 2026 · from an attendance list · trained 12 Oct 2026" */
  details: string;
};

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

/**
 * "Training credits" on an admin's page for one person: officer training they did in person (at
 * a TLI event, say) credited for a round, with Remove, and a form to add one (club and role from
 * their profile). Calls /api/admin/users/:id/training-credits.
 */
export function TrainingCredits({
  userId,
  userName,
  credits,
  rounds,
  defaultRoundId,
  roles,
  defaults,
}: {
  userId: string;
  userName: string;
  credits: TrainingCreditItem[];
  rounds: { id: string; label: string }[];
  defaultRoundId: string;
  roles: readonly string[];
  defaults: { clubNumber: string; officerRole: string };
}) {
  const router = useRouter();
  const formId = useId();
  const [roundId, setRoundId] = useState(defaultRoundId);
  const [clubNumber, setClubNumber] = useState(defaults.clubNumber);
  const [officerRole, setOfficerRole] = useState(defaults.officerRole);
  const [reason, setReason] = useState("");
  const [trainedOn, setTrainedOn] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy("add");
    setStatus(null);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(userId)}/training-credits`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roundId, clubNumber, officerRole, reason, trainedOn }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to add the training credit.");
        return;
      }
      setStatus("Training credit added. It counts as trained in the Clubs report.");
      setReason("");
      setTrainedOn("");
      router.refresh();
    } catch {
      setError("Unable to add the training credit. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(credit: TrainingCreditItem) {
    setBusy(credit.id);
    setStatus(null);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(userId)}/training-credits/${encodeURIComponent(credit.id)}`,
        { method: "DELETE" },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to remove the training credit.");
        return;
      }
      setStatus(`Removed the credit for ${credit.roundName}.`);
      router.refresh();
    } catch {
      setError("Unable to remove the training credit. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Training credits</h3>
        </CardTitle>
        <CardDescription>
          Officer training {userName} did in person, at a TLI event for example. A credit counts
          like finishing an officer-training course in that round, for the club and role given here,
          so they don't need to redo the videos and aren't reminded. One per round.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {credits.length === 0 ? (
          <p className="text-sm text-muted-foreground">{userName} has no training credits.</p>
        ) : (
          <ul className="space-y-2">
            {credits.map((credit) => (
              <li
                key={credit.id}
                className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1 text-sm">
                  <p className="font-medium">
                    {credit.roundName}: {credit.officerRole}, {credit.club}
                  </p>
                  <p>{credit.reason}</p>
                  <p className="text-xs text-muted-foreground">{credit.details}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11 sm:min-h-8"
                  disabled={busy !== null}
                  aria-label={`Remove the training credit for ${credit.roundName}`}
                  onClick={() => remove(credit)}
                >
                  {busy === credit.id ? "Removing…" : "Remove"}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {rounds.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Add a training round first to credit training.
          </p>
        ) : (
          <form onSubmit={add} className="space-y-4" aria-labelledby={`${formId}-title`}>
            <p id={`${formId}-title`} className="text-sm font-medium">
              Credit training done in person
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={`${formId}-round`}>Round</Label>
                <select
                  id={`${formId}-round`}
                  value={roundId}
                  onChange={(event) => setRoundId(event.target.value)}
                  className={SELECT_CLASS}
                >
                  {rounds.map((round) => (
                    <option key={round.id} value={round.id}>
                      {round.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${formId}-date`}>Training date (optional)</Label>
                <Input
                  id={`${formId}-date`}
                  type="date"
                  value={trainedOn}
                  onChange={(event) => setTrainedOn(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${formId}-club`}>Club number</Label>
                <Input
                  id={`${formId}-club`}
                  value={clubNumber}
                  onChange={(event) => setClubNumber(event.target.value)}
                  inputMode="numeric"
                  placeholder="9682"
                  required
                  maxLength={20}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${formId}-role`}>Club officer role</Label>
                <select
                  id={`${formId}-role`}
                  value={officerRole}
                  onChange={(event) => setOfficerRole(event.target.value)}
                  className={SELECT_CLASS}
                  required
                >
                  <option value="">Choose a role</option>
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor={`${formId}-reason`}>Reason</Label>
                <Input
                  id={`${formId}-reason`}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Attended TLI Durban, 12 Oct"
                  required
                  minLength={3}
                  maxLength={200}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Club and role are filled in from {userName}'s profile; change them if they were an
              officer elsewhere when trained.
            </p>
            <Button type="submit" className="min-h-11" disabled={busy !== null}>
              {busy === "add" ? "Adding…" : "Add training credit"}
            </Button>
          </form>
        )}

        <div aria-live="polite" className="text-sm">
          {status ? <p className="font-medium">{status}</p> : null}
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
