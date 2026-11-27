"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * "Copy WhatsApp message" for a club officer. Falls back to showing the text to copy by hand when
 * the clipboard is blocked. The outcome is announced in a polite live region.
 */
export function CopyWhatsAppMessage({ message }: { message: string }) {
  const statusId = useId();
  const messageId = useId();
  const [status, setStatus] = useState<string | null>(null);
  const [showMessage, setShowMessage] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setStatus("Copied. Paste it into your club's WhatsApp group.");
    } catch {
      setShowMessage(true);
      setStatus("Couldn't copy automatically. Select the message below and copy it.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          className="min-h-11 w-full sm:w-auto"
          aria-describedby={statusId}
          onClick={copy}
        >
          Copy WhatsApp message
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full sm:w-auto"
          aria-expanded={showMessage}
          onClick={() => setShowMessage((value) => !value)}
        >
          {showMessage ? "Hide message" : "Show message"}
        </Button>
      </div>
      <p
        id={statusId}
        role="status"
        aria-live="polite"
        className="text-sm font-medium empty:hidden"
      >
        {status}
      </p>
      {showMessage ? (
        <div className="space-y-1">
          <label htmlFor={messageId} className="text-xs font-medium">
            WhatsApp message
          </label>
          <textarea
            id={messageId}
            readOnly
            value={message}
            rows={10}
            className="w-full rounded-lg border border-input bg-transparent p-2 text-sm"
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}
    </div>
  );
}
