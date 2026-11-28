"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";

type Props = {
  /** Leaders who'd be emailed now. */
  recipients: number;
  /** Not trained, but reminded in the last few days, so skipped. */
  recentlyReminded: number;
  /** Not trained, but reminder emails are off. */
  optedOut: number;
  intervalDays: number;
};

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * "Remind leaders who haven't finished" (backlog 7.7): asks once ("Email 4 leaders?") and then
 * POSTs /api/admin/leaders/reminders.
 */
export function LeaderReminderButton({
  recipients,
  recentlyReminded,
  optedOut,
  intervalDays,
}: Props) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const skipped = [
    recentlyReminded ? `${recentlyReminded} reminded in the last ${intervalDays} days` : "",
    optedOut ? `${optedOut} with reminders off` : "",
  ].filter(Boolean);

  async function send() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/leaders/reminders", { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage({ kind: "error", text: result.error ?? "Unable to send the reminders." });
        return;
      }
      const extra = result.failed ? ` ${plural(result.failed, "email")} failed.` : "";
      setMessage({ kind: "ok", text: `Reminded ${plural(result.sent, "leader")}.${extra}` });
      setConfirming(false);
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: "Unable to send. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {recipients === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nobody to remind right now
          {skipped.length ? ` (${skipped.join(", ")})` : ""}.
        </p>
      ) : confirming ? (
        <div className="space-y-2 rounded-lg border p-3 text-sm">
          <p>
            Email {plural(recipients, "leader")} who haven't finished, with the courses each still
            has to do?
            {skipped.length ? ` Skipping ${skipped.join(" and ")}.` : ""}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button className="min-h-11" disabled={busy} onClick={send}>
              {busy ? "Sending…" : `Send ${plural(recipients, "reminder")}`}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="min-h-11 w-full md:w-auto"
          onClick={() => {
            setMessage(null);
            setConfirming(true);
          }}
        >
          Remind {plural(recipients, "leader")} who haven't finished
        </Button>
      )}
      {message ? (
        <p
          role="status"
          className={message.kind === "ok" ? "text-sm text-primary" : "text-sm text-destructive"}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
