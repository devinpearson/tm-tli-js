"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Level = "AREA" | "DIVISION" | "DISTRICT";

export type LeaderAccessScope = { id: string; label: string };

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

/**
 * "Leader access" on an admin's page for one person: their Area / Division Director scopes, with
 * Remove, and a form to add one (prefilled from their profile). Calls
 * /api/admin/users/:id/leader-scopes.
 */
export function LeaderAccess({
  userId,
  userName,
  scopes,
  suggestion,
}: {
  userId: string;
  userName: string;
  scopes: LeaderAccessScope[];
  suggestion: { level: Level; district: string; division: string; area: string };
}) {
  const router = useRouter();
  const formId = useId();
  const [level, setLevel] = useState<Level>(suggestion.level);
  const [district, setDistrict] = useState(suggestion.district);
  const [division, setDivision] = useState(suggestion.division);
  const [area, setArea] = useState(suggestion.area);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy("add");
    setStatus(null);
    setError(null);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/leader-scopes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          level,
          district,
          division: level === "DISTRICT" ? null : division,
          area: level === "AREA" ? area : null,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to add leader access.");
        return;
      }
      setStatus("Leader access added.");
      router.refresh();
    } catch {
      setError("Unable to add leader access. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(scope: LeaderAccessScope) {
    setBusy(scope.id);
    setStatus(null);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(userId)}/leader-scopes/${encodeURIComponent(scope.id)}`,
        { method: "DELETE" },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to remove leader access.");
        return;
      }
      setStatus(`Removed ${scope.label}.`);
      router.refresh();
    } catch {
      setError("Unable to remove leader access. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Leader access</h3>
        </CardTitle>
        <CardDescription>
          An Area or Division Director sees a read-only view of officer training for the clubs in
          their area or division under "My area" or "My division", and can remind those clubs. It
          gives no admin tools and no quiz scores.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {scopes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{userName} has no leader access.</p>
        ) : (
          <ul className="space-y-2">
            {scopes.map((scope) => (
              <li
                key={scope.id}
                className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-sm font-medium">{scope.label}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11 sm:min-h-8"
                  disabled={busy !== null}
                  aria-label={`Remove ${scope.label}`}
                  onClick={() => remove(scope)}
                >
                  {busy === scope.id ? "Removing…" : "Remove"}
                </Button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={add} className="space-y-4" aria-labelledby={`${formId}-title`}>
          <p id={`${formId}-title`} className="text-sm font-medium">
            Add leader access
          </p>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor={`${formId}-level`}>Level</Label>
              <select
                id={`${formId}-level`}
                value={level}
                onChange={(event) => setLevel(event.target.value as Level)}
                className={SELECT_CLASS}
              >
                <option value="AREA">Area Director</option>
                <option value="DIVISION">Division Director</option>
                <option value="DISTRICT">Whole district</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${formId}-district`}>District</Label>
              <Input
                id={`${formId}-district`}
                value={district}
                onChange={(event) => setDistrict(event.target.value)}
                placeholder="74"
                required
                maxLength={20}
              />
            </div>
            {level !== "DISTRICT" ? (
              <div className="space-y-2">
                <Label htmlFor={`${formId}-division`}>Division</Label>
                <Input
                  id={`${formId}-division`}
                  value={division}
                  onChange={(event) => setDivision(event.target.value)}
                  placeholder="D"
                  required
                  maxLength={20}
                />
              </div>
            ) : null}
            {level === "AREA" ? (
              <div className="space-y-2">
                <Label htmlFor={`${formId}-area`}>Area</Label>
                <Input
                  id={`${formId}-area`}
                  value={area}
                  onChange={(event) => setArea(event.target.value)}
                  placeholder="01"
                  required
                  maxLength={20}
                />
              </div>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Filled in from {userName}'s profile where it has a district, division and area.
          </p>
          <Button type="submit" className="min-h-11" disabled={busy !== null}>
            {busy === "add" ? "Adding…" : "Add leader access"}
          </Button>
        </form>

        <div aria-live="polite" className="text-sm">
          {status ? <p className="font-medium">{status}</p> : null}
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
