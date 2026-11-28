"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Where the last link was sent, so the "check your email" screen can show it. Kept in
 * sessionStorage, not the URL, so the address stays out of browser history and server logs.
 */
export const SENT_TO_KEY = "tli-link-sent-to";

function rememberSentTo(address: string) {
  try {
    sessionStorage.setItem(SENT_TO_KEY, address);
  } catch {
    // Private mode or storage blocked: the screen just won't show the address.
  }
}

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
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  // After registering, the register form left the address here (read after mount, not during
  // render, so the server and browser render the same thing).
  useEffect(() => {
    if (!sent) return;
    try {
      setSentTo(sessionStorage.getItem(SENT_TO_KEY));
    } catch {
      // Ignore: the address is a convenience.
    }
  }, [sent]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    await sendLink(email.toLowerCase());
  }

  async function sendLink(address: string, again = false) {
    setLoading(true);
    setError(null);

    try {
      const result = await signIn("email", {
        email: address,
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

      rememberSentTo(address);
      setSentTo(address);
      setResent(again);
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
        <CardTitle>
          {sent ? (justRegistered ? "Confirm your email" : "Check your email") : "Sign in"}
        </CardTitle>
        <CardDescription>
          {sent
            ? sentTo
              ? `We sent a link to ${sentTo}.`
              : "We sent you a link by email."
            : "Enter your email and we'll send you a magic link to continue training."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sent ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {justRegistered
                ? "Open it to confirm your address. Your account is created when you use the link, and it works for 24 hours."
                : "If there's an account for that address you'll get a sign-in link; if not, the email explains how to register. The link works once, for 24 hours."}
            </p>
            <p className="text-sm text-muted-foreground">
              Not in your inbox after a few minutes? Check your spam or promotions folder.
            </p>
            {resent ? (
              <p role="status" className="text-sm text-primary">
                Sent again.
              </p>
            ) : null}
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            {process.env.NODE_ENV === "development" ? (
              <p className="text-xs text-muted-foreground">
                Development: no email is sent. The message is printed in the server console.
              </p>
            ) : null}
            {/* After registering too: signing in with an address that has a pending registration
                sends the "confirm your account" email again (src/lib/registration.ts). */}
            {sentTo ? (
              <Button
                variant="outline"
                className="w-full min-h-11"
                disabled={loading}
                onClick={() => sendLink(sentTo, true)}
              >
                {loading ? "Sending..." : "Send it again"}
              </Button>
            ) : null}
            {justRegistered ? (
              <Link
                href="/register"
                className="flex min-h-11 w-full items-center justify-center rounded-lg border text-sm font-medium hover:bg-muted"
              >
                Wrong address? Register again
              </Link>
            ) : (
              <Button
                variant="outline"
                className="w-full min-h-11"
                onClick={() => {
                  setSent(false);
                  setResent(false);
                }}
              >
                Use a different email
              </Button>
            )}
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
        {/* Not to someone who has just registered: they have an account on the way. */}
        {sent && justRegistered ? null : (
          <p className="mt-6 text-center text-sm text-muted-foreground">
            New here?{" "}
            <Link href="/register" className="font-medium text-primary">
              Create an account
            </Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
