"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Candidate = {
  id: string;
  name: string;
  email: string;
  memberNumber: string;
  clubNumber: string | null;
  role: "LEARNER" | "ADMIN";
};

type Preview = {
  duplicate: { id: string; name: string; email: string; memberNumber: string };
  counts: {
    courses: number;
    courseConflicts: number;
    lessons: number;
    lessonsCombined: number;
    completions: number;
    quizAttempts: number;
    trainingCredits: number;
    trainingCreditsDropped: number;
    leaderScopes: number;
    leaderScopesDropped: number;
    uploads: number;
  };
  courseConflicts: {
    courseTitle: string;
    winner: "keep" | "duplicate";
    keptStatus: string;
    droppedStatus: string;
  }[];
  droppedCredits: string[];
};

const STATUS: Record<string, string> = {
  NOT_STARTED: "not started",
  IN_PROGRESS: "in progress",
  COMPLETED: "completed",
};

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * "Merge another account into this one" on the page of the account to keep: find the duplicate,
 * preview what moves and what conflicts, and confirm by typing the duplicate's email. Uses
 * GET /api/admin/users (search), GET and POST /api/admin/users/:id/merge.
 */
export function MergeAccounts({
  userId,
  userName,
  initialDuplicate = null,
}: {
  userId: string;
  userName: string;
  /** Chosen already (a "Review merge" link from the users list): its preview loads at once. */
  initialDuplicate?: Candidate | null;
}) {
  const router = useRouter();
  const formId = useId();
  const [search, setSearch] = useState("");
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<"search" | "preview" | "merge" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const previewed = useRef(false);

  async function find(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setDone(null);
    setPreview(null);
    if (search.trim().length < 2) {
      setError("Type at least two characters of a name, email or member number.");
      return;
    }
    setBusy("search");
    try {
      const params = new URLSearchParams({ q: search.trim(), pageSize: "10" });
      const response = await fetch(`/api/admin/users?${params}`);
      const result = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(result?.users)) {
        setError(result?.error ?? "Unable to search.");
        return;
      }
      setCandidates((result.users as Candidate[]).filter((user) => user.id !== userId));
    } catch {
      setError("Unable to search. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function choose(candidate: Candidate) {
    setError(null);
    setConfirm("");
    setBusy("preview");
    try {
      const params = new URLSearchParams({ duplicateId: candidate.id });
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(userId)}/merge?${params}`,
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setPreview(null);
        setError(result.error ?? "Unable to preview the merge.");
        return;
      }
      setPreview(result);
    } catch {
      setError("Unable to preview the merge. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for the duplicate in the link
  useEffect(() => {
    if (!initialDuplicate || previewed.current) return;
    previewed.current = true;
    setCandidates([initialDuplicate]);
    void choose(initialDuplicate);
  }, []);

  async function merge(event: React.FormEvent) {
    event.preventDefault();
    if (!preview) return;
    setError(null);
    setBusy("merge");
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ duplicateId: preview.duplicate.id, confirm }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to merge the accounts.");
        return;
      }
      setDone(
        `Merged ${preview.duplicate.name} <${preview.duplicate.email}> into ${userName}. The duplicate account was removed.`,
      );
      setPreview(null);
      setCandidates(null);
      setSearch("");
      setConfirm("");
      router.refresh();
    } catch {
      setError("Unable to merge. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const counts = preview?.counts;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Merge another account into this one</h3>
        </CardTitle>
        <CardDescription>
          For someone who registered twice. Everything on the duplicate (progress, completions and
          certificates, training credits, quiz attempts, leader access) moves to {userName}, and the
          duplicate account is deleted. This can't be undone.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form onSubmit={find} className="space-y-2">
          <Label htmlFor={`${formId}-search`}>Find the duplicate account</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id={`${formId}-search`}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name, email or member number"
              maxLength={100}
            />
            <Button type="submit" variant="outline" className="min-h-11" disabled={busy !== null}>
              {busy === "search" ? "Searching…" : "Search"}
            </Button>
          </div>
        </form>

        {candidates ? (
          candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">No other account matches.</p>
          ) : (
            <ul className="space-y-2" aria-label="Possible duplicates">
              {candidates.map((candidate) => (
                <li
                  key={candidate.id}
                  className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="text-sm break-words">
                    <span className="font-medium">{candidate.name}</span> · {candidate.email} · #
                    {candidate.memberNumber}
                    {candidate.clubNumber ? ` · club ${candidate.clubNumber}` : ""}
                    {candidate.role === "ADMIN" ? " · admin" : ""}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-11 sm:min-h-8"
                    disabled={busy !== null}
                    aria-label={`Preview merging ${candidate.name} <${candidate.email}>`}
                    onClick={() => choose(candidate)}
                  >
                    {preview?.duplicate.id === candidate.id ? "Previewed" : "Preview merge"}
                  </Button>
                </li>
              ))}
            </ul>
          )
        ) : null}

        {preview && counts ? (
          <form
            onSubmit={merge}
            className="space-y-4 rounded-lg border border-destructive/40 p-4"
            aria-labelledby={`${formId}-preview`}
          >
            <p id={`${formId}-preview`} className="text-sm font-medium">
              Merge {preview.duplicate.name} &lt;{preview.duplicate.email}&gt;, member #
              {preview.duplicate.memberNumber}, into {userName}
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>
                Moves {plural(counts.completions, "completion")} (certificate codes stay valid),{" "}
                progress in {plural(counts.courses, "course")},{" "}
                {plural(counts.quizAttempts, "quiz attempt")},{" "}
                {plural(counts.trainingCredits, "training credit")},{" "}
                {plural(counts.leaderScopes, "leader scope")} and {plural(counts.uploads, "upload")}
                .
              </li>
              {preview.courseConflicts.map((conflict) => (
                <li key={conflict.courseTitle}>
                  Both have “{conflict.courseTitle}”: keeps{" "}
                  {conflict.winner === "keep" ? `${userName}'s` : "the duplicate's"}{" "}
                  {STATUS[conflict.keptStatus] ?? conflict.keptStatus} progress, drops the{" "}
                  {STATUS[conflict.droppedStatus] ?? conflict.droppedStatus} one. Lessons watched on
                  either count.
                </li>
              ))}
              {preview.droppedCredits.length > 0 ? (
                <li>
                  Drops the duplicate's training credit for{" "}
                  {preview.droppedCredits.map((name) => `“${name}”`).join(", ")}: {userName} is
                  already credited for that round.
                </li>
              ) : null}
              {counts.leaderScopesDropped > 0 ? (
                <li>
                  Drops {plural(counts.leaderScopesDropped, "leader scope")} {userName} already has.
                </li>
              ) : null}
              <li>
                Past completions and credits keep the name, club and role they were earned under.
              </li>
            </ul>
            <div className="space-y-2">
              <Label htmlFor={`${formId}-confirm`}>Type {preview.duplicate.email} to confirm</Label>
              <Input
                id={`${formId}-confirm`}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="destructive"
                className="min-h-11"
                disabled={
                  busy !== null ||
                  confirm.trim().toLowerCase() !== preview.duplicate.email.toLowerCase()
                }
              >
                {busy === "merge" ? "Merging…" : "Merge and delete the duplicate"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={busy !== null}
                onClick={() => {
                  setPreview(null);
                  setConfirm("");
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}

        <div aria-live="polite" className="text-sm">
          {done ? <p className="font-medium">{done}</p> : null}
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
