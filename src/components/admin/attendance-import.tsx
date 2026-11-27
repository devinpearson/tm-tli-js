"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Person = {
  line: number;
  userId: string;
  name: string;
  memberNumber: string;
  clubNumber: string | null;
  clubName: string | null;
  officerRole: string | null;
};

type Preview = {
  round: { id: string; name: string };
  credited?: number;
  toCredit: (Person & { role: string })[];
  alreadyCredited: Person[];
  notCreditable: (Person & { problem: string })[];
  unmatched: {
    line: number;
    memberNumber: string | null;
    email: string | null;
    name: string | null;
  }[];
  invalid: { line: number; text: string }[];
  duplicates: number;
};

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

function club(person: Person) {
  if (!person.clubNumber) return "no club";
  return person.clubName ? `${person.clubName} (#${person.clubNumber})` : `#${person.clubNumber}`;
}

function Section({
  title,
  note,
  children,
  count,
}: {
  title: string;
  note?: string;
  count: number;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold">
        {title} ({count})
      </h4>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      <ul className="space-y-1 text-sm">{children}</ul>
    </section>
  );
}

/**
 * Upload or paste an attendance list, check who it matches, then credit them. Calls
 * /api/admin/training-credits/attendance twice: once to preview, once with confirm.
 */
export function AttendanceImport({
  rounds,
  defaultRoundId,
  maxChars,
  maxRows,
}: {
  rounds: { id: string; label: string }[];
  defaultRoundId: string;
  maxChars: number;
  maxRows: number;
}) {
  const formId = useId();
  const [roundId, setRoundId] = useState(defaultRoundId);
  const [reason, setReason] = useState("");
  const [trainedOn, setTrainedOn] = useState("");
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"preview" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function changed<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setPreview(null);
    };
  }

  async function readFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError(null);
    if (!file) return;
    if (file.size > maxChars) {
      setError(`That file is too large. Split it into files of at most ${maxChars / 1000} KB.`);
      return;
    }
    changed(setText)(await file.text());
  }

  async function submit(confirm: boolean) {
    setBusy(confirm ? "confirm" : "preview");
    setError(null);
    try {
      const response = await fetch("/api/admin/training-credits/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roundId, reason, trainedOn, text, confirm }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to check the list.");
        return;
      }
      setPreview(result as Preview);
    } catch {
      setError("Unable to reach TLI. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const done = preview?.credited !== undefined;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>Attendance list</h3>
          </CardTitle>
          <CardDescription>
            A CSV file or a pasted list with a member number or email per person, with or without a
            heading row (comma, semicolon or tab separated). At most {maxRows} people at a time.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit(false);
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={`${formId}-round`}>Round</Label>
                <select
                  id={`${formId}-round`}
                  value={roundId}
                  onChange={(event) => changed(setRoundId)(event.target.value)}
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
                  onChange={(event) => changed(setTrainedOn)(event.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor={`${formId}-reason`}>Reason</Label>
                <Input
                  id={`${formId}-reason`}
                  value={reason}
                  onChange={(event) => changed(setReason)(event.target.value)}
                  placeholder="Attended TLI Durban, 12 Oct"
                  required
                  minLength={3}
                  maxLength={200}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor={`${formId}-file`}>CSV file</Label>
                <Input
                  id={`${formId}-file`}
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  onChange={readFile}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor={`${formId}-text`}>Or paste the list</Label>
                <textarea
                  id={`${formId}-text`}
                  value={text}
                  onChange={(event) => changed(setText)(event.target.value)}
                  rows={8}
                  maxLength={maxChars}
                  placeholder={"Member number,Name\nPN-01234567,Ann Smith\n"}
                  className="w-full rounded-lg border border-input bg-transparent p-2.5 font-mono text-base md:text-sm"
                />
              </div>
            </div>
            <Button type="submit" className="min-h-11" disabled={busy !== null || !text.trim()}>
              {busy === "preview" ? "Checking…" : "Check the list"}
            </Button>
          </form>
          <div aria-live="polite" className="mt-3 text-sm">
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h3>{done ? "Credited" : "Check before crediting"}</h3>
            </CardTitle>
            <CardDescription aria-live="polite">
              {done
                ? `${preview.credited} officer${preview.credited === 1 ? "" : "s"} credited for ${preview.round.name}. They count as trained in the Clubs report now.`
                : `${preview.toCredit.length} officer${preview.toCredit.length === 1 ? "" : "s"} will be credited for ${preview.round.name}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <Section title={done ? "Credited" : "Will be credited"} count={preview.toCredit.length}>
              {preview.toCredit.map((person) => (
                <li key={person.userId}>
                  {person.name} #{person.memberNumber}: {person.role}, {club(person)}
                </li>
              ))}
            </Section>
            <Section
              title="Already credited for this round"
              note="Left as they are."
              count={preview.alreadyCredited.length}
            >
              {preview.alreadyCredited.map((person) => (
                <li key={person.userId}>
                  {person.name} #{person.memberNumber}, {club(person)}
                </li>
              ))}
            </Section>
            <Section
              title="Registered, but nothing to credit"
              note="Their profile has no club or no club officer role. Credit them one at a time from their page under Users, choosing the club and role."
              count={preview.notCreditable.length}
            >
              {preview.notCreditable.map((person) => (
                <li key={person.userId}>
                  <a href={`/admin/users/${encodeURIComponent(person.userId)}`}>
                    {person.name} #{person.memberNumber}
                  </a>
                  : {person.problem}
                </li>
              ))}
            </Section>
            <Section
              title="Not registered on TLI"
              note="Nobody on TLI has this member number or email. Ask them to register, then credit them from their page or import the list again."
              count={preview.unmatched.length}
            >
              {preview.unmatched.map((entry) => (
                <li key={entry.line}>
                  Line {entry.line}:{" "}
                  {[entry.name, entry.memberNumber, entry.email].filter(Boolean).join(", ")}
                </li>
              ))}
            </Section>
            <Section title="Rows without a member number or email" count={preview.invalid.length}>
              {preview.invalid.map((row) => (
                <li key={row.line}>
                  Line {row.line}: {row.text || "(empty)"}
                </li>
              ))}
            </Section>
            {preview.duplicates > 0 ? (
              <p className="text-sm text-muted-foreground">
                {preview.duplicates} repeated row{preview.duplicates === 1 ? "" : "s"} ignored.
              </p>
            ) : null}
            {done ? null : (
              <Button
                type="button"
                className="min-h-11"
                disabled={busy !== null || preview.toCredit.length === 0}
                onClick={() => submit(true)}
              >
                {busy === "confirm"
                  ? "Crediting…"
                  : `Credit ${preview.toCredit.length} officer${preview.toCredit.length === 1 ? "" : "s"}`}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
