"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * "Copy" buttons for text to share (the registration link and message), with the text shown in a
 * read-only field to copy by hand when the clipboard is blocked.
 */
export function CopyText({ items }: { items: { label: string; text: string; copied: string }[] }) {
  const statusId = useId();
  const fieldId = useId();
  const [status, setStatus] = useState<string | null>(null);
  const [manual, setManual] = useState<{ label: string; text: string } | null>(null);

  async function copy(item: { label: string; text: string; copied: string }) {
    try {
      await navigator.clipboard.writeText(item.text);
      setStatus(item.copied);
      setManual(null);
    } catch {
      setManual(item);
      setStatus("Couldn't copy automatically. Select the text below and copy it.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {items.map((item) => (
          <Button
            key={item.label}
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11 sm:min-h-8"
            aria-describedby={statusId}
            onClick={() => copy(item)}
          >
            {item.label}
          </Button>
        ))}
      </div>
      <p id={statusId} role="status" aria-live="polite" className="text-xs font-medium">
        {status}
      </p>
      {manual ? (
        <div className="space-y-1">
          <label htmlFor={fieldId} className="text-xs font-medium">
            {manual.label}
          </label>
          <textarea
            id={fieldId}
            readOnly
            value={manual.text}
            rows={5}
            className="w-full rounded-lg border border-input bg-transparent p-2 text-sm"
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}
    </div>
  );
}
