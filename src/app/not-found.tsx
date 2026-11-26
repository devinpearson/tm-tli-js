import type { Metadata } from "next";

import { ButtonLink } from "@/components/ui/button-link";

export const metadata: Metadata = { title: "Page not found | TLI Training" };

/** Any URL that matches no route. "/" takes signed-in people on to their dashboard. */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="max-w-md space-y-4 text-center">
        <p className="text-sm font-medium text-muted-foreground">404 · TLI Training</p>
        <h1 className="text-2xl font-semibold tracking-tight">We couldn&apos;t find that page</h1>
        <p className="text-muted-foreground">The link may be mistyped, or the page has moved.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <ButtonLink href="/">Home</ButtonLink>
          <ButtonLink href="/courses" variant="outline">
            Courses
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
