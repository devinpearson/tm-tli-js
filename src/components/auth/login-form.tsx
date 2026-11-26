"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const RATE_LIMIT_MESSAGE = "Too many sign-in attempts. Please wait a few minutes and try again.";

export function LoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "RateLimit" ? RATE_LIMIT_MESSAGE : null,
  );
  const [sent, setSent] = useState(searchParams.get("verify") === "1");
  const justRegistered = searchParams.get("registered") === "1";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const result = await signIn("email", {
        email: email.toLowerCase(),
        redirect: false,
        callbackUrl: searchParams.get("callbackUrl") ?? "/dashboard",
      });

      if (result?.error) {
        setError(
          result.error === "RateLimit" || result.status === 429
            ? RATE_LIMIT_MESSAGE
            : "Unable to send the sign-in link. Please try again.",
        );
        return;
      }

      setSent(true);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>Sign in</CardTitle>
        <CardDescription>
          Enter your email and we&apos;ll send you a magic link to continue training.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sent ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {justRegistered && sent
                ? "Check your email for a link to confirm your address. Your account is created when you use it, and the link works for 24 hours."
                : "Check your email. If there's an account for that address you'll get a sign-in link; if not, the email explains how to register."}
            </p>
            {process.env.NODE_ENV === "development" ? (
              <p className="text-xs text-muted-foreground">
                Development: no email is sent. The message is printed in the server console.
              </p>
            ) : null}
            <Button variant="outline" className="w-full min-h-11" onClick={() => setSent(false)}>
              Use a different email
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full min-h-11" disabled={loading}>
              {loading ? "Sending link..." : "Send magic link"}
            </Button>
          </form>
        )}
        <p className="mt-6 text-center text-sm text-muted-foreground">
          New here?{" "}
          <Link href="/register" className="font-medium text-primary">
            Create an account
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
