"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Role = "LEARNER" | "ADMIN";

/**
 * The Learner / Admin control on the users list. PATCHes /api/admin/users and refreshes the page
 * either way: one change can alter what's allowed for other rows (who the last admin is), and a
 * refusal means the list was out of date.
 */
export function UserRoleControl({
  userId,
  userName,
  role,
  demotionBlockMessage,
  triggerClassName,
}: {
  userId: string;
  userName: string;
  role: Role;
  /** Why this admin can't be made a learner, or null when they can (or already are one). */
  demotionBlockMessage: string | null;
  triggerClassName: string;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(next: Role) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role: next }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) setError(result.error ?? "Unable to change the role.");
      router.refresh();
    } catch {
      setError("Unable to change the role.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-1">
      <Select
        value={role}
        disabled={saving || demotionBlockMessage !== null}
        onValueChange={(value) => {
          if ((value === "LEARNER" || value === "ADMIN") && value !== role) change(value);
        }}
      >
        <SelectTrigger className={triggerClassName} aria-label={`Access for ${userName}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="LEARNER">Learner</SelectItem>
          <SelectItem value="ADMIN">Admin</SelectItem>
        </SelectContent>
      </Select>
      {demotionBlockMessage ? (
        <p className="max-w-xs text-xs text-muted-foreground">{demotionBlockMessage}</p>
      ) : null}
      {error ? (
        <p role="alert" className="max-w-xs text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
