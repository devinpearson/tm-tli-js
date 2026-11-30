"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { SENT_TO_KEY } from "@/components/auth/login-form";
import { ClubPicker, type PickedClub } from "@/components/clubs/club-picker";
import { AdditionalRolesField } from "@/components/profile/additional-roles-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { CONSENT_REQUIRED_MESSAGE } from "@/lib/legal";
import { CLUB_REQUIRED_MESSAGE, needsClub } from "@/lib/officer-roles";
import { MEMBER_PROFILE_URL } from "@/lib/toastmasters-links";
import { toastmastersYear } from "@/lib/toastmasters-year";

export function RegisterForm({ initialError = null }: { initialError?: string | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [form, setForm] = useState({
    memberNumber: "",
    email: "",
    name: "",
    officerRole: "",
    termLabel: "",
  });

  const [additionalOfficerRoles, setAdditionalOfficerRoles] = useState<string[]>([]);
  const [club, setClub] = useState<PickedClub | null>(null);
  const [clubUnpicked, setClubUnpicked] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);

  // Club officers must give their club; district leaders may leave it empty (backlog 9.1).
  const clubRequired = needsClub({
    officerRole: form.officerRole,
    additionalOfficerRoles: form.officerRole ? additionalOfficerRoles : [],
  });

  function updateField(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (clubUnpicked) {
      setError("Choose your club from the list, or clear the club search to register without one.");
      return;
    }
    if (clubRequired && !club) {
      setError(CLUB_REQUIRED_MESSAGE);
      return;
    }
    if (!acceptTerms) {
      setError(CONSENT_REQUIRED_MESSAGE);
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          officerRole: form.officerRole || undefined,
          additionalOfficerRoles: form.officerRole
            ? additionalOfficerRoles.filter((role) => role !== form.officerRole)
            : [],
          // The server looks the club up and fills in its district, division and area.
          clubNumber: club?.clubNumber ?? "",
          district: club?.district ?? "",
          acceptTerms,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Registration failed.");
        return;
      }

      const result = await signIn("email", {
        email: form.email.toLowerCase(),
        redirect: false,
        callbackUrl: "/dashboard",
      });

      if (result?.error) {
        // The registration is saved but no email went out (for example, too many requests): send
        // them to the login form to ask for the link again, rather than saying to check email.
        router.push(result.error === "RateLimit" ? "/login?error=RateLimit" : "/login");
        return;
      }

      // The confirmation screen shows the address from here (not from the URL).
      try {
        sessionStorage.setItem(SENT_TO_KEY, form.email.toLowerCase());
      } catch {
        // Storage blocked: the screen just won't show the address.
      }
      router.push("/login?verify=1&registered=1");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>Create account</CardTitle>
        <CardDescription>
          Register with your Toastmasters details to access leadership training.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="memberNumber">Member number</Label>
            <p id="memberNumber-hint" className="text-sm text-muted-foreground">
              It's on{" "}
              <a
                href={MEMBER_PROFILE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary underline underline-offset-4"
              >
                your profile at toastmasters.org
                <span className="sr-only"> (opens in a new tab)</span>
              </a>{" "}
              once you sign in there, and on your membership card. Your club's VP Education or
              Secretary can also look it up.
            </p>
            <Input
              id="memberNumber"
              autoComplete="off"
              aria-describedby="memberNumber-hint"
              required
              value={form.memberNumber}
              onChange={(event) => updateField("memberNumber", event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
              autoComplete="name"
              required
              value={form.name}
              onChange={(event) => updateField("name", event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={(event) => updateField("email", event.target.value)}
            />
          </div>
          <ClubPicker
            id="club"
            value={club}
            onChange={setClub}
            onUnpickedTextChange={setClubUnpicked}
            label={clubRequired ? "Club" : "Club (optional)"}
            hint={
              clubRequired
                ? "Search by club name or number. Your training counts for this club."
                : "Search by club name or number. Leave it empty if you don't belong to a club."
            }
          />
          <div className="space-y-2">
            <Label htmlFor="officerRole">Officer role</Label>
            <Select
              value={form.officerRole}
              onValueChange={(value) => updateField("officerRole", value ?? "")}
            >
              <SelectTrigger id="officerRole" className="w-full" aria-label="Officer role">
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
          <AdditionalRolesField
            mainRole={form.officerRole}
            value={additionalOfficerRoles}
            onChange={setAdditionalOfficerRoles}
          />
          <div className="space-y-2">
            <Label htmlFor="termLabel">Term</Label>
            <Input
              id="termLabel"
              value={form.termLabel}
              onChange={(event) => updateField("termLabel", event.target.value)}
              placeholder={toastmastersYear()}
            />
          </div>
          <div className="flex items-start gap-3">
            <Checkbox
              id="acceptTerms"
              checked={acceptTerms}
              onCheckedChange={(value) => setAcceptTerms(value === true)}
              aria-required="true"
              className="mt-1"
            />
            {/* Clicking a link opens the page in a new tab without ticking the box. */}
            <Label htmlFor="acceptTerms" className="block text-sm leading-6 font-normal">
              I agree to the{" "}
              <Link
                href="/terms"
                target="_blank"
                rel="noopener"
                className="font-medium text-primary underline underline-offset-2"
              >
                Terms of Use
              </Link>{" "}
              and have read the{" "}
              <Link
                href="/privacy"
                target="_blank"
                rel="noopener"
                className="font-medium text-primary underline underline-offset-2"
              >
                Privacy notice
              </Link>
              .
            </Label>
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="w-full min-h-11" disabled={loading}>
            {loading ? "Creating account..." : "Register and send magic link"}
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already registered?{" "}
          <Link href="/login" className="font-medium text-primary">
            Sign in
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
