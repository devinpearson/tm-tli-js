"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * Shares the certificate's public check link (/verify/<code>), which shows only the name,
 * course, date and round. Uses the phone's share sheet (WhatsApp, email…) where the browser has
 * one, and copies the link otherwise.
 */
export function ShareButton({ url, text }: { url: string; text: string }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "TLI Training certificate", text, url });
        return;
      } catch (error) {
        // The person closed the share sheet: nothing to do.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      window.prompt("Copy this link to share your certificate:", url);
    }
  }

  return (
    <Button type="button" variant="outline" className="min-h-11" onClick={share}>
      {copied ? <Check className="size-4" /> : <Share2 className="size-4" />}
      <span aria-live="polite">{copied ? "Link copied" : "Share"}</span>
    </Button>
  );
}
