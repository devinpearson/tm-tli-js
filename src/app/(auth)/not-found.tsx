import { ButtonLink } from "@/components/ui/button-link";

export default function AuthNotFound() {
  return (
    <div className="mx-auto w-full max-w-md space-y-4 rounded-xl border bg-card p-6">
      <h2 className="text-xl font-semibold tracking-tight">We couldn&apos;t find that page</h2>
      <p className="text-sm text-muted-foreground">The link may be mistyped or out of date.</p>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/login">Sign in</ButtonLink>
        <ButtonLink href="/register" variant="outline">
          Register
        </ButtonLink>
      </div>
    </div>
  );
}
