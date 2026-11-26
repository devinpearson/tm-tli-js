"use client";

import { signOut } from "next-auth/react";
import { useEffect, useState } from "react";

import { ClubPicker, type PickedClub } from "@/components/clubs/club-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OFFICER_ROLES } from "@/lib/constants";

type Profile = {
  memberNumber: string;
  name: string;
  email: string;
  clubNumber: string;
  clubName: string;
  district: string;
  division: string;
  area: string;
  officerRole: string;
  termLabel: string;
  role: string;
};

/** The stored club as the picker shows it, or null when there's none. */
function storedClub(profile: Profile): PickedClub | null {
  if (!profile.clubNumber) return null;
  return {
    clubNumber: profile.clubNumber,
    clubName: profile.clubName || null,
    district: profile.district || null,
    division: profile.division || null,
    area: profile.area || null,
  };
}

export function ProfileForm() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [club, setClub] = useState<PickedClub | null>(null);
  const [clubUnpicked, setClubUnpicked] = useState(false);

  useEffect(() => {
    fetch("/api/profile")
      .then((response) => response.json())
      .then((data) => {
        if (data && typeof data.memberNumber === "string") {
          setProfile(data);
          setClub(storedClub(data));
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!profile) return;
    if (clubUnpicked) {
      setMessage(null);
      setError("Choose your club from the list, or clear the club search to save without one.");
      return;
    }
    setSaving(true);
    setMessage(null);
    setError(null);

    const response = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: profile.name,
        officerRole: profile.officerRole,
        termLabel: profile.termLabel,
        // The server looks the club up and fills in its name, district, division and area.
        clubNumber: club?.clubNumber ?? "",
        // With no club, a district saved without one is kept; clearing a club clears its district.
        district: club ? (club.district ?? "") : profile.clubNumber ? "" : profile.district,
      }),
    });
    const data = await response.json();
    setSaving(false);

    if (!response.ok) {
      setError(data.error ?? "Unable to update profile.");
      return;
    }

    setProfile(data);
    setClub(storedClub(data));
    setMessage("Profile updated.");
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading profile...</p>;
  }

  if (!profile) {
    return <p className="text-sm text-destructive">Unable to load profile.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Profile</h2>
        <p className="mt-1 text-muted-foreground">
          Update your Toastmasters details for reporting.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your details</CardTitle>
          <CardDescription>
            Member #{profile.memberNumber} · {profile.role}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Full name</Label>
              <Input
                id="name"
                value={profile.name}
                onChange={(event) => setProfile({ ...profile, name: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" value={profile.email} disabled />
            </div>
            <ClubPicker
              id="club"
              label="Club"
              value={club}
              onChange={setClub}
              onUnpickedTextChange={setClubUnpicked}
            />
            {!club && !profile.clubNumber && profile.district ? (
              <p className="text-sm text-muted-foreground">No club · District {profile.district}</p>
            ) : null}
            <div className="space-y-2">
              <Label>Officer role</Label>
              <Select
                value={profile.officerRole}
                onValueChange={(value) => setProfile({ ...profile, officerRole: value ?? "" })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {OFFICER_ROLES.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="termLabel">Term</Label>
              <Input
                id="termLabel"
                value={profile.termLabel}
                onChange={(event) => setProfile({ ...profile, termLabel: event.target.value })}
              />
            </div>
            {message ? <p className="text-sm text-primary">{message}</p> : null}
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="min-h-11 w-full" disabled={saving}>
              {saving ? "Saving..." : "Save profile"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full"
        onClick={() => signOut({ callbackUrl: "/login" })}
      >
        Sign out
      </Button>
    </div>
  );
}
