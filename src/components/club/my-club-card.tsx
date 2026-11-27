import { ChevronRight, Users } from "lucide-react";
import Link from "next/link";

import type { MyClubView } from "@/lib/my-club";

/** The dashboard's one-line club summary for club officers, linking to "My club". */
export function MyClubCard({
  view,
}: {
  view: Pick<MyClubView, "trainedCount" | "total" | "needed">;
}) {
  return (
    <Link
      href="/club"
      className="flex min-h-11 items-center gap-3 rounded-lg border px-4 py-3 text-sm transition-colors hover:bg-muted/50"
    >
      <Users className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-medium">
          Your club: {view.trainedCount} of {view.total} officers trained this round
        </span>
        <span className="text-muted-foreground">
          {" "}
          — {view.needed > 0 ? `needs ${view.needed} more` : "goal reached"}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
