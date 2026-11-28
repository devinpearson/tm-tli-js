"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Props = {
  courseId: string;
  block: "no_roles" | "draft" | "announced" | null;
  /** "Club Treasurers". */
  audience: string;
  recipients: number;
  alreadyStarted: number;
  optedOut: number;
  /** "28 Nov 2026 by Lerato M." when it was announced. */
  announced: string | null;
};

type Preview = { recipients: number; message: { subject: string; text: string } | null };

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * "Tell the Club Treasurers" on the course editor (backlog 9.6): once a course aimed at roles is
 * published, email the registered learners in those roles about it, once. Shows the email first.
 */
export function CourseAnnouncement({
  courseId,
  block,
  audience,
  recipients,
  alreadyStarted,
  optedOut,
  announced,
}: Props) {
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const skipped = [
    alreadyStarted ? `${alreadyStarted} already started it` : "",
    optedOut ? `${optedOut} with reminder emails off` : "",
  ].filter(Boolean);

  async function load() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/courses/${courseId}/announce`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage({ kind: "error", text: result.error ?? "Unable to prepare the email." });
        return;
      }
      setPreview(result);
    } catch {
      setMessage({ kind: "error", text: "Unable to prepare the email. Check your connection." });
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/courses/${courseId}/announce`, { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage({ kind: "error", text: result.error ?? "Unable to send the announcement." });
        return;
      }
      const failed = result.failed ? ` ${plural(result.failed, "email")} failed.` : "";
      setMessage({ kind: "ok", text: `Emailed ${plural(result.sent, "learner")}.${failed}` });
      setPreview(null);
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: "Unable to send. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  let body: React.ReactNode;
  if (block === "announced") {
    body = <p className="text-sm text-muted-foreground">Announced {announced}.</p>;
  } else if (block === "draft") {
    body = (
      <p className="text-sm text-muted-foreground">
        Once the course is published you can email the {plural(recipients, "registered learner")} in
        these roles who haven't opened it, once.
      </p>
    );
  } else if (recipients === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        Nobody to email right now{skipped.length ? ` (${skipped.join(", ")})` : ""}.
      </p>
    );
  } else if (preview?.message) {
    body = (
      <div className="space-y-3 text-sm">
        <p>
          Email {plural(preview.recipients, "learner")}?{" "}
          {skipped.length ? `Skipping ${skipped.join(" and ")}.` : ""} This can be done once.
        </p>
        <div className="rounded-lg border bg-muted/40 p-3">
          <p className="font-medium">{preview.message.subject}</p>
          <pre className="mt-2 font-sans text-xs whitespace-pre-wrap text-muted-foreground">
            {preview.message.text}
          </pre>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className="min-h-11" disabled={busy} onClick={send}>
            {busy ? "Sending…" : `Send to ${plural(preview.recipients, "learner")}`}
          </Button>
          <Button
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => setPreview(null)}
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="space-y-2 text-sm">
        <p>
          {plural(recipients, "registered learner")} in these roles haven't opened it yet
          {skipped.length ? ` (not counting ${skipped.join(" or ")})` : ""}.
        </p>
        <Button
          variant="outline"
          className="min-h-11 w-full md:w-auto"
          disabled={busy}
          onClick={load}
        >
          {busy ? "Preparing…" : `Email the ${plural(recipients, "registered learner")}`}
        </Button>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Tell the {audience}</h3>
        </CardTitle>
        <CardDescription>
          Learners only find a new course if they look. Email the ones in its roles once it's
          published, with a link to it. Reminder emails' unsubscribe applies.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {body}
        {message ? (
          <p
            role="status"
            className={message.kind === "ok" ? "text-sm text-primary" : "text-sm text-destructive"}
          >
            {message.text}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
