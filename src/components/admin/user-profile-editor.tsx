"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { ClubPicker, type PickedClub } from "@/components/clubs/club-picker";
import { AdditionalRolesField } from "@/components/profile/additional-roles-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { OFFICER_ROLES } from "@/lib/constants";

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

export type EditableProfile = {
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string | null;
  additionalOfficerRoles?: string[];
};

function storedClub(profile: EditableProfile): PickedClub | null {
  if (!profile.clubNumber) return null;
  return {
    clubNumber: profile.clubNumber,
    clubName: profile.clubName,
    district: profile.district,
    division: profile.division,
    area: profile.area,
  };
}

/**
 * "Club and officer role" on an admin's page for one person: corrects them after club elections.
 * PATCH /api/admin/users/:id; the club is looked up like on a profile. Audited.
 */
export function UserProfileEditor({
  userId,
  userName,
  profile,
}: {
  userId: string;
  userName: string;
  profile: EditableProfile;
}) {
  const router = useRouter();
  const formId = useId();
  const [club, setClub] = useState<PickedClub | null>(storedClub(profile));
  const [clubUnpicked, setClubUnpicked] = useState(false);
  const knownRole = (OFFICER_ROLES as readonly string[]).includes(profile.officerRole ?? "");
  const [officerRole, setOfficerRole] = useState(knownRole ? (profile.officerRole ?? "") : "");
  const [additionalOfficerRoles, setAdditionalOfficerRoles] = useState<string[]>(
    profile.additionalOfficerRoles ?? [],
  );
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    setError(null);
    if (clubUnpicked) {
      setError("Choose the club from the list, or clear the club search to save without one.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clubNumber: club?.clubNumber ?? "",
          // With no club, the district on the profile is kept; clearing a club clears it.
          district: club
            ? (club.district ?? "")
            : profile.clubNumber
              ? ""
              : (profile.district ?? ""),
          officerRole,
          additionalOfficerRoles: officerRole
            ? additionalOfficerRoles.filter((role) => role !== officerRole)
            : [],
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to save the club and role.");
        return;
      }
      setStatus(result.changed ? "Saved. The change is in the audit log." : "Nothing to change.");
      router.refresh();
    } catch {
      setError("Unable to save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Club and officer role</h3>
        </CardTitle>
        <CardDescription>
          Correct {userName}'s club or role after club elections. Past completions and credits keep
          the club and role they were earned under; only new ones use these.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4">
          <ClubPicker
            id={`${formId}-club`}
            label="Club"
            value={club}
            onChange={setClub}
            onUnpickedTextChange={setClubUnpicked}
          />
          <div className="space-y-2">
            <Label htmlFor={`${formId}-role`}>Officer role</Label>
            <select
              id={`${formId}-role`}
              value={officerRole}
              onChange={(event) => setOfficerRole(event.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">No role</option>
              {OFFICER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
            {profile.officerRole && !knownRole ? (
              <p className="text-xs text-muted-foreground">
                Their profile says “{profile.officerRole}”, which isn't one of these roles.
              </p>
            ) : null}
          </div>
          <AdditionalRolesField
            mainRole={officerRole}
            value={additionalOfficerRoles}
            onChange={setAdditionalOfficerRoles}
            who="they"
          />
          <Button type="submit" className="min-h-11" disabled={saving}>
            {saving ? "Saving…" : "Save club and role"}
          </Button>
          <div aria-live="polite" className="text-sm">
            {status ? <p className="font-medium">{status}</p> : null}
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
