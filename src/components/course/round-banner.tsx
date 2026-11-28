import { CalendarClock } from "lucide-react";

import { type RoundBannerAudience, roundBannerMessage } from "@/lib/dashboard-summary";
import { type RoundDates, roundEndsLabel } from "@/lib/training-rounds";

/**
 * The officer training round that's open now and when it ends, for the learner's dashboard. Only
 * club officers are told about "your club's" goal (backlog 7.7).
 */
export function RoundBanner({
  round,
  timeZone,
  audience,
}: {
  round: RoundDates;
  timeZone: string;
  audience: RoundBannerAudience;
}) {
  return (
    <div className="flex gap-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
      <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <p>
        <span className="font-medium">Officer training round: {round.name}</span>{" "}
        <span className="text-muted-foreground">
          ({roundEndsLabel(round, new Date(), timeZone)}). {roundBannerMessage(audience)}
        </span>
      </p>
    </div>
  );
}
