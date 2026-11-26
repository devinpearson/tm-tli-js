"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { SaveProblem } from "@/components/course/use-video-progress";

/** Shown under every player: the speed policy, and a warning when progress isn't being saved. */
export function PlayerNotices({ saveProblem }: { saveProblem: SaveProblem | null }) {
  const pathname = usePathname();

  return (
    <>
      {saveProblem ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
        >
          {saveProblem === "signedOut" ? (
            <>
              You've been signed out.{" "}
              <Link
                href={`/login?callbackUrl=${encodeURIComponent(pathname)}`}
                className="underline underline-offset-2"
              >
                Sign in again
              </Link>{" "}
              to keep saving your progress.
            </>
          ) : saveProblem === "locked" ? (
            "This lesson is locked until you finish the earlier lessons, so your progress here isn't being saved."
          ) : (
            "This lesson is no longer available, so your progress here isn't being saved."
          )}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        This video plays at normal speed because your watch time counts towards completion.
      </p>
    </>
  );
}
