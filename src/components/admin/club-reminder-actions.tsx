"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Person = { name: string; roles: string[] };

type Preview = {
  senderName: string;
  subject: string;
  messages: (Person & { text: string })[];
  skipped: (Person & { reason: "reminders_off" })[];
};

/** "Ann P. (Club President)": the same short form the server uses. */
function shortPerson(person: Person): string {
  const parts = person.name.trim().split(/\s+/).filter(Boolean);
  const name =
    parts.length > 1
      ? `${parts[0]} ${Array.from(parts[parts.length - 1])[0]?.toLocaleUpperCase() ?? ""}.`
      : (parts[0] ?? "");
  return person.roles.length ? `${name} (${person.roles.join(" and ")})` : name;
}

function againFrom(nextAt: string | undefined): string {
  if (!nextAt) return "";
  const date = new Date(nextAt);
  if (Number.isNaN(date.getTime())) return "";
  return ` · again from ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date)}`;
}

/**
 * Per club: "Remind outstanding officers" and "Copy WhatsApp message".
 *
 * The reminder button first opens a preview (GET on `endpoint`): who it goes to, who's skipped,
 * and the email exactly as it will be sent, in the sender's name. "Send" posts it. Afterwards,
 * and while the club can't be reminded again, the button is off and says when it was reminded
 * and by whom. With nobody registered to remind there is no button, only the WhatsApp message.
 * Outcomes are announced in a polite live region.
 */
export function ClubReminderActions({
  clubLabel,
  clubNumber,
  roundId,
  canRemind,
  disabledReason,
  outstanding,
  rateLimited,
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
  /** People registered at the club who haven't finished. */
  outstanding: number;
  /** Reminded too recently to remind again. */
  rateLimited: boolean;
  /** "Reminded 2 days ago by Ann P. · again from 30 Nov", or null. */
  lastReminded: string | null;
  whatsAppMessage: string;
  endpoint?: string;
}) {
  const router = useRouter();
  const statusId = useId();
  const messageId = useId();
  const [status, setStatus] = useState<string | null>(null);
  const [showMessage, setShowMessage] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  /** Set once this page has sent the reminder, until the refreshed page says so itself. */
  const [sentLabel, setSentLabel] = useState<string | null>(null);

  const params = new URLSearchParams({ clubNumber, roundId });

  async function openPreview() {
    setOpen(true);
    setLoading(true);
    setPreview(null);
    setPreviewError(null);
    try {
      const response = await fetch(`${endpoint}?${params.toString()}`);
      const result = await response.json().catch(() => ({}));
      if (response.ok) setPreview(result as Preview);
      else setPreviewError(result.error ?? "Unable to prepare the reminder.");
    } catch {
      setPreviewError("Unable to prepare the reminder. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function send() {
    setSending(true);
    setPreviewError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubNumber, roundId }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        const people: Person[] = result.recipients ?? [];
        const skipped = result.optedOut
          ? ` ${result.optedOut} skipped because they turned reminder emails off.`
          : "";
        const failed = result.failed ? ` ${result.failed} couldn't be sent.` : "";
        setSentLabel(`Reminded just now by you${againFrom(result.nextAt)}`);
        setStatus(
          `Reminded: ${people.map(shortPerson).join(", ") || `${result.sent} officers`}.${skipped}${failed}`,
        );
        setOpen(false);
        router.refresh();
      } else {
        setPreviewError(result.error ?? "Unable to send the reminder.");
      }
    } catch {
      setPreviewError("Unable to send the reminder. Check your connection and try again.");
    } finally {
      setSending(false);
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

  const reminded = rateLimited ? (lastReminded ?? sentLabel) : (sentLabel ?? null);
  const nobodyToRemind = outstanding === 0 && !reminded;

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {reminded ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-auto min-h-11 whitespace-normal text-left sm:min-h-8"
            disabled
            aria-describedby={statusId}
          >
            {reminded}
          </Button>
        ) : nobodyToRemind ? null : (
          <Button
            type="button"
            size="sm"
            className="min-h-11 sm:min-h-8"
            disabled={!canRemind}
            aria-label={`Remind outstanding officers of ${clubLabel}`}
            aria-describedby={statusId}
            aria-haspopup="dialog"
            onClick={openPreview}
          >
            Remind outstanding officers
          </Button>
        )}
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
        {nobodyToRemind ? <p>Nobody to remind yet: nobody registered here is waiting.</p> : null}
        {!reminded && lastReminded ? <p>{lastReminded}</p> : null}
        {!canRemind && !reminded && !nobodyToRemind && disabledReason ? (
          <p>{disabledReason}</p>
        ) : null}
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

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !sending) setOpen(false);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Remind {clubLabel}'s officers</DialogTitle>
            <DialogDescription>
              {preview
                ? `Sent in ${preview.senderName}'s name. Check who gets it and the message, then send.`
                : "Preparing the reminder…"}
            </DialogDescription>
          </DialogHeader>
          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading the preview…
            </p>
          ) : null}
          {preview ? (
            <div className="space-y-4 text-sm">
              <section className="space-y-1">
                <h3 className="font-medium">
                  Goes to {preview.messages.length} officer
                  {preview.messages.length === 1 ? "" : "s"}
                </h3>
                <ul className="list-disc pl-5">
                  {preview.messages.map((message) => (
                    <li key={`${message.name}-${message.roles.join()}`}>
                      {message.name}
                      {message.roles.length ? ` (${message.roles.join(" and ")})` : ""}
                    </li>
                  ))}
                </ul>
              </section>
              {preview.skipped.length ? (
                <section className="space-y-1">
                  <h3 className="font-medium">Not emailed</h3>
                  <ul className="list-disc pl-5 text-muted-foreground">
                    {preview.skipped.map((person) => (
                      <li key={`${person.name}-${person.roles.join()}`}>
                        {person.name}
                        {person.roles.length ? ` (${person.roles.join(" and ")})` : ""}: turned
                        reminder emails off
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <section className="space-y-2">
                <h3 className="font-medium">The email</h3>
                <p>
                  <span className="text-muted-foreground">Subject: </span>
                  {preview.subject}
                </p>
                {preview.messages.map((message, index) => (
                  <details
                    key={`${message.name}-${message.roles.join()}`}
                    open={index === 0}
                    className="rounded-lg border p-2"
                  >
                    <summary className="cursor-pointer font-medium">To {message.name}</summary>
                    <pre className="mt-2 font-sans text-xs whitespace-pre-wrap break-words">
                      {message.text}
                    </pre>
                  </details>
                ))}
              </section>
            </div>
          ) : null}
          {previewError ? (
            <p role="alert" className="text-sm text-destructive">
              {previewError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={sending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={!preview || sending}
              onClick={send}
            >
              {sending
                ? "Sending…"
                : preview
                  ? `Send to ${preview.messages.length} officer${preview.messages.length === 1 ? "" : "s"}`
                  : "Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
