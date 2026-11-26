import { CalendarClock } from "lucide-react";

import { type RoundDates, roundEndsLabel } from "@/lib/training-rounds";

/** The officer training round that's open now and when it ends, for the learner's dashboard. */
export function RoundBanner({ round, timeZone }: { round: RoundDates; timeZone: string }) {
  return (
    <div className="flex gap-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
      <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <p>
        <span className="font-medium">Officer training round: {round.name}</span>{" "}
        <span className="text-muted-foreground">
          ({roundEndsLabel(round, new Date(), timeZone)}). Courses marked “Counts for officer
          training” and finished in this round count towards your club's officer training goal.
        </span>
      </p>
    </div>
  );
}
