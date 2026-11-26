"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ATTESTATION_STATEMENT } from "@/lib/constants";

export function AttestationForm({ courseId, disabled }: { courseId: string; disabled?: boolean }) {
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit() {
    if (!checked) return;
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/attestation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Unable to submit attestation.");
        return;
      }
      setDone(true);
      // Load the page afresh to show the completion and certificate link. router.refresh() was
      // unreliable here under load (an older in-flight page request could land after it and put
      // "In progress" back); completing a course happens once, so a full reload is fine.
      window.location.reload();
    } catch {
      setError("Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <p role="status" className="text-sm text-primary">
        Attestation submitted. Course complete!
      </p>
    );
  }

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div>
        <h3 className="text-base font-semibold">Course attestation</h3>
        <p className="mt-2 text-sm text-muted-foreground">{ATTESTATION_STATEMENT}</p>
      </div>
      <div className="flex items-start gap-3">
        <Checkbox
          id="attestation"
          checked={checked}
          onCheckedChange={(value) => setChecked(value === true)}
          disabled={disabled || loading}
          className="mt-1"
        />
        <Label htmlFor="attestation" className="text-sm leading-6">
          I agree to the statement above.
        </Label>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="button"
        className="min-h-11 w-full md:w-auto"
        disabled={!checked || disabled || loading}
        onClick={handleSubmit}
      >
        {loading ? "Submitting..." : "Complete course"}
      </Button>
    </div>
  );
}
