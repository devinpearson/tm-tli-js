"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * Per club: "Remind outstanding officers" (POST /api/admin/clubs/reminders) and "Copy WhatsApp
 * message". The outcome is announced in a polite live region, so it reaches screen readers.
 */
export function ClubReminderActions({
  clubLabel,
  clubNumber,
  roundId,
  canRemind,
  disabledReason,
  lastReminded,
  whatsAppMessage,
  endpoint = "/api/admin/clubs/reminders",
}: {
  clubLabel: string;
  clubNumber: string;
  roundId: string;
  /** False while rate-limited, outside the open round, or with nobody to email. */
  canRemind: boolean;
  /** Why the button is off, shown beside it. */
  disabledReason: string | null;
  /** "Last reminded 2 days ago (…) by …", or null. */
  lastReminded: string | null;
  whatsAppMessage: string;
  endpoint?: string;
}) {
  const router = useRouter();
  const statusId = useId();
  const messageId = useId();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [showMessage, setShowMessage] = useState(false);

  async function remind() {
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubNumber, roundId }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        const skipped = result.optedOut
          ? ` ${result.optedOut} skipped because they turned reminder emails off.`
          : "";
        const failed = result.failed ? ` ${result.failed} couldn't be sent.` : "";
        setStatus(
          `Reminder sent to ${result.sent} officer${result.sent === 1 ? "" : "s"}.${skipped}${failed}`,
        );
        router.refresh();
      } else {
        setStatus(result.error ?? "Unable to send the reminder.");
      }
    } catch {
      setStatus("Unable to send the reminder. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(whatsAppMessage);
      setStatus("WhatsApp message copied. Paste it into the club's group.");
      setShowMessage(false);
    } catch {
      // Clipboard blocked (permissions, insecure context): show the text to copy by hand.
      setShowMessage(true);
      setStatus("Couldn't copy automatically. Select the message below and copy it.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button
          type="button"
          size="sm"
          className="min-h-11 sm:min-h-8"
          disabled={!canRemind || busy}
          aria-label={`Remind outstanding officers of ${clubLabel}`}
          aria-describedby={statusId}
          onClick={remind}
        >
          {busy ? "Sending…" : "Remind outstanding officers"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11 sm:min-h-8"
          aria-label={`Copy WhatsApp message for ${clubLabel}`}
          aria-describedby={statusId}
          onClick={copy}
        >
          Copy WhatsApp message
        </Button>
      </div>
      <div id={statusId} className="space-y-1 text-xs text-muted-foreground">
        {lastReminded ? <p>{lastReminded}</p> : null}
        {!canRemind && disabledReason ? <p>{disabledReason}</p> : null}
        <p role="status" aria-live="polite" className="font-medium text-foreground">
          {status}
        </p>
      </div>
      {showMessage ? (
        <div className="space-y-1">
          <label htmlFor={messageId} className="text-xs font-medium">
            WhatsApp message for {clubLabel}
          </label>
          <textarea
            id={messageId}
            readOnly
            value={whatsAppMessage}
            rows={8}
            className="w-full rounded-lg border border-input bg-transparent p-2 text-sm"
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}
    </div>
  );
}
