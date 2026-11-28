import { officialAsOfLabel, officialStaleNote } from "@/lib/official-count";

/**
 * When Toastmasters' figures are from, shown once near a report's summary: "Toastmasters, as of
 * 25 Nov", and a warning when they're older than a few days. Nothing when the date isn't known.
 */
export function OfficialAsOf({
  asOf,
  timeZone,
  now = new Date(),
  what = "officers-trained counts",
}: {
  asOf: string | null | undefined;
  timeZone: string;
  now?: Date;
  /** What the Toastmasters figures are, for the sentence: "officers-trained counts", "club list". */
  what?: string;
}) {
  if (!asOf) return null;
  const stale = officialStaleNote(asOf, now, timeZone);
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{officialAsOfLabel(asOf, now, timeZone)}</span>:
      its {what} are from that day's reports.
      {stale ? (
        <>
          {" "}
          <span role="status" className="font-medium text-foreground">
            {stale}
          </span>
          , so recent training won't show there yet.
        </>
      ) : null}
    </p>
  );
}
