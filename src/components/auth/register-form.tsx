"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState } from "react";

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

  const [club, setClub] = useState<PickedClub | null>(null);
  const [clubUnpicked, setClubUnpicked] = useState(false);

  function updateField(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (clubUnpicked) {
      setError("Choose your club from the list, or clear the club search to register without one.");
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
          // The server looks the club up and fills in its district, division and area.
          clubNumber: club?.clubNumber ?? "",
          district: club?.district ?? "",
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
            <Input
              id="memberNumber"
              required
              value={form.memberNumber}
              onChange={(event) => updateField("memberNumber", event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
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
          />
          <div className="space-y-2">
            <Label>Officer role</Label>
            <Select
              value={form.officerRole}
              onValueChange={(value) => updateField("officerRole", value ?? "")}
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
              value={form.termLabel}
              onChange={(event) => updateField("termLabel", event.target.value)}
              placeholder="2025-2026"
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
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
